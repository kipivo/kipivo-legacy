use crate::RunStore;
use anyhow::{Context, Result};
use encoding_rs::UTF_8;
use process_wrap::tokio::{CommandWrap, KillOnDrop};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;
use tokio::sync::watch;
use tokio::time::{sleep, Instant};

pub fn assert_kipivo_root(repo: &Path) -> Result<(), String> {
    let authorized = fs::read(repo.join("package.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .is_some_and(|manifest| {
            let workspaces = &manifest["workspaces"];
            let packages = workspaces
                .as_array()
                .or_else(|| workspaces["packages"].as_array());
            manifest["name"] == "@kipivo/monorepo"
                && packages.is_some_and(|items| items.iter().any(|p| p == "apps/*"))
                && manifest["scripts"]["check"].is_string()
                && repo.join("apps/web/package.json").is_file()
        });
    if authorized {
        Ok(())
    } else {
        Err("Run kipivo serve from the root of a trusted Kipivo checkout.".into())
    }
}

pub async fn execute_check(
    store: RunStore,
    id: String,
    repo: PathBuf,
    timeout: Duration,
    shutdown: watch::Receiver<bool>,
) -> Result<(), String> {
    store.start(&id).map_err(|e| e.to_string())?;
    let mut command = Command::new("bun");
    command.args(["run", "check"]).current_dir(repo);
    let outcome = supervise(command, &store, &id, timeout, shutdown).await;
    let (code, error) = match outcome {
        Ok((status, reason)) => (status.code(), reason.or_else(|| signal_error(status))),
        Err(e) => (None, Some(e.to_string())),
    };
    store
        .finish(&id, code, error.as_deref())
        .map_err(|e| e.to_string())
}

#[cfg(unix)]
fn signal_error(status: ExitStatus) -> Option<String> {
    use std::os::unix::process::ExitStatusExt;
    status
        .signal()
        .map(|number| match nix::sys::signal::Signal::try_from(number) {
            Ok(signal) => format!("terminated by {signal}"),
            Err(_) => format!("terminated by signal {number}"),
        })
}

#[cfg(windows)]
fn signal_error(_: ExitStatus) -> Option<String> {
    None
}

async fn supervise(
    mut command: Command,
    store: &RunStore,
    id: &str,
    timeout: Duration,
    mut shutdown: watch::Receiver<bool>,
) -> Result<(ExitStatus, Option<String>)> {
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut command = CommandWrap::from(command);
    command.wrap(KillOnDrop);
    #[cfg(unix)]
    command.wrap(process_wrap::tokio::ProcessGroup::leader());
    #[cfg(windows)]
    command.wrap(process_wrap::tokio::JobObject);
    let mut child = command.spawn().context("could not start bun run check")?;
    let stdout = child.stdout().take().unwrap();
    let stderr = child.stderr().take().unwrap();
    let output = async {
        tokio::try_join!(capture(stdout, store, id), capture(stderr, store, id))?;
        Ok::<(), anyhow::Error>(())
    };
    let deadline = sleep(timeout);
    tokio::pin!(output, deadline);
    let mut drained = false;
    let mut status = None;
    let mut reason = None;

    // Keep the deadline armed until both pipes close, including when a descendant
    // inherited stdout and outlived its parent.
    while status.is_none() || !drained {
        let stop = tokio::select! {
            result = &mut output, if !drained => {
                drained = true;
                if let Err(e) = result { e.to_string() } else { continue; }
            }
            result = child.wait(), if status.is_none() => {
                status = Some(result?);
                continue;
            }
            _ = shutdown.wait_for(|closing| *closing), if reason.is_none() => "interrupted".to_owned(),
            _ = &mut deadline => "timeout".to_owned(),
        };
        if reason.is_some() {
            break;
        }
        reason = Some(stop);
        #[cfg(unix)]
        let _ = child.signal(nix::sys::signal::SIGTERM as i32);
        #[cfg(windows)]
        let _ = child.start_kill();
        deadline
            .as_mut()
            .reset(Instant::now() + Duration::from_secs(5));
    }
    if reason.is_some() {
        // A descendant may ignore TERM even after the direct child and its pipes exit.
        let _ = child.start_kill();
    }
    let status = match status {
        Some(status) => status,
        None => child.wait().await?,
    };
    Ok((status, reason))
}

async fn capture(mut pipe: impl AsyncRead + Unpin, store: &RunStore, id: &str) -> Result<()> {
    let mut buf = [0u8; 8192];
    let mut decoder = UTF_8.new_decoder_without_bom_handling();
    let mut text = String::new();
    loop {
        let n = pipe.read(&mut buf).await?;
        text.clear();
        text.reserve(decoder.max_utf8_buffer_length(n).unwrap());
        let (_, consumed, _) = decoder.decode_to_string(&buf[..n], &mut text, n == 0);
        debug_assert_eq!(consumed, n);
        store.append_log(id, &text)?;
        if n == 0 {
            return Ok(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use crate::RunnerEvent;
    use serde_json::json;
    use tempfile::tempdir;
    use tokio::io::AsyncWriteExt;

    #[test]
    fn requires_a_complete_checkout_and_accepts_both_workspace_layouts() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        let web = root.join("apps/web");
        fs::create_dir_all(&web).unwrap();
        for workspaces in [json!(["apps/*"]), json!({"packages":["apps/*"]})] {
            let mut manifest = json!({
                "name":"@kipivo/monorepo", "workspaces":workspaces,
                "scripts":{"check":"bun check.mjs"}
            });
            fs::write(root.join("package.json"), manifest.to_string()).unwrap();
            assert!(assert_kipivo_root(root).is_err());
            fs::write(web.join("package.json"), "{}").unwrap();
            assert!(assert_kipivo_root(root).is_ok());
            manifest["scripts"]["check"] = Value::Bool(true);
            fs::write(root.join("package.json"), manifest.to_string()).unwrap();
            assert!(assert_kipivo_root(root).is_err());
            fs::remove_file(web.join("package.json")).unwrap();
        }
    }

    #[tokio::test]
    async fn decodes_utf8_across_reads_and_replaces_malformed_or_incomplete_bytes() {
        let dir = tempdir().unwrap();
        let store = RunStore::open_read_write(&dir.path().join("state")).unwrap();
        let id = store.submit().unwrap();
        let (mut writer, reader) = tokio::io::duplex(1);
        let (sent, result) = tokio::join!(
            async move {
                writer.write_all("猫\0🐈".as_bytes()).await?;
                writer.write_all(&[0xff, 0xe0]).await?;
                writer.shutdown().await
            },
            capture(reader, &store, &id)
        );
        sent.unwrap();
        result.unwrap();
        assert_eq!(store.get(&id).unwrap().unwrap().0.logs, "猫\0🐈��");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn interrupts_the_check_and_drains_graceful_exit_output() {
        let dir = tempdir().unwrap();
        let store = RunStore::open_read_write(&dir.path().join("state")).unwrap();
        let id = store.submit().unwrap();
        let (_snapshot, mut events) = store.subscribe().unwrap().unwrap();
        let (shutdown, receiver) = watch::channel(false);
        let mut command = Command::new("sh");
        command.args([
            "-c",
            "trap 'echo stopped >&2; exit 0' TERM; echo started; while :; do :; done",
        ]);
        let stop = async move {
            loop {
                if matches!(events.recv().await.unwrap(), RunnerEvent::Log{chunk,..} if chunk.contains("started"))
                {
                    shutdown.send(true).unwrap();
                    return;
                }
            }
        };
        let (outcome, ()) = tokio::join!(
            supervise(command, &store, &id, Duration::from_secs(5), receiver),
            stop
        );
        let (status, reason) = outcome.unwrap();
        assert!(
            status.success(),
            "status={status:?}, reason={reason:?}, logs={:?}",
            store.get(&id).unwrap().unwrap().0.logs
        );
        assert_eq!(reason.as_deref(), Some("interrupted"));
        assert!(store.get(&id).unwrap().unwrap().0.logs.contains("stopped"));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn times_out_descendants_holding_the_pipe_after_the_parent_exits() {
        let dir = tempdir().unwrap();
        let store = RunStore::open_read_write(&dir.path().join("state")).unwrap();
        let id = store.submit().unwrap();
        let (_sender, receiver) = watch::channel(false);
        let mut command = Command::new("sh");
        command.args(["-c", "sleep 30 & exit 0"]);
        let (_, reason) = tokio::time::timeout(
            Duration::from_secs(8),
            supervise(command, &store, &id, Duration::from_millis(150), receiver),
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(reason.as_deref(), Some("timeout"));
    }
}
