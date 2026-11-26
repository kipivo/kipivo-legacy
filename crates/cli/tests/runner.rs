use reqwest::{Client, Response, StatusCode};
use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::Duration;
use tokio::time::{sleep, timeout};

const BIN: &str = env!("CARGO_BIN_EXE_kipivo");
const INSTANCE: &str = "x-kipivo-runner-instance";

struct Process(Child);

impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[cfg(unix)]
async fn stop(process: &mut Process) {
    assert!(Command::new("kill")
        .args(["-TERM", &process.0.id().to_string()])
        .status()
        .unwrap()
        .success());
    let status = timeout(Duration::from_secs(10), async {
        loop {
            if let Some(status) = process.0.try_wait().unwrap() {
                break status;
            }
            sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("runner should stop on SIGTERM");
    assert!(status.success(), "runner exited with {status}");
}

async fn start(repo: &Path, home: &Path) -> (Process, String, String) {
    let mut process = Process(
        Command::new(BIN)
            .args(["serve", "--port", "0"])
            .env("KIPIVO_HOME", home)
            .current_dir(repo)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .spawn()
            .unwrap(),
    );
    let connection = timeout(Duration::from_secs(10), async {
        loop {
            assert!(
                process.0.try_wait().unwrap().is_none(),
                "runner exited before listening"
            );
            if let Ok(bytes) = fs::read(home.join("runner.json")) {
                break serde_json::from_slice::<Value>(&bytes).unwrap();
            }
            sleep(Duration::from_millis(15)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(connection["pid"], process.0.id());
    let url = format!("http://127.0.0.1:{}/v1/runs", connection["port"]);
    (
        process,
        url,
        connection["token"].as_str().unwrap().to_owned(),
    )
}

// SSE delivery and HTTP chunking have separate boundaries.
struct Events {
    response: Response,
    pending: Vec<u8>,
}

impl Events {
    async fn next(&mut self) -> Value {
        timeout(Duration::from_secs(10), async {
            loop {
                if let Some(index) = self.pending.windows(2).position(|w| w == b"\n\n") {
                    let frame = self.pending.drain(..index + 2).collect::<Vec<_>>();
                    if let Some(data) = frame.strip_prefix(b"data:") {
                        return serde_json::from_slice(data).unwrap();
                    }
                } else {
                    self.pending
                        .extend_from_slice(&self.response.chunk().await.unwrap().unwrap());
                }
            }
        })
        .await
        .expect("runner event")
    }
}

#[tokio::test]
async fn protects_loopback_requests_streams_updates_and_recovers_on_reconnect() {
    let dir = tempfile::tempdir().unwrap();
    let repo = dir.path();
    let home = repo.join("state");
    fs::create_dir_all(repo.join("apps/web")).unwrap();
    fs::write(repo.join("apps/web/package.json"), "{}").unwrap();
    fs::write(
        repo.join("package.json"),
        json!({
            "name":"@kipivo/monorepo","workspaces":["apps/*"], "scripts":{"check":"bun check.mjs"}
        })
        .to_string(),
    )
    .unwrap();
    fs::write(
        repo.join("check.mjs"),
        r#"
        console.log("testing an active check");
        while (!(await Bun.file("finish").exists())) await Bun.sleep(10);
        console.log("complete");
    "#,
    )
    .unwrap();
    let (mut runner, url, token) = start(repo, &home).await;
    let client = Client::builder().no_proxy().build().unwrap();
    let get = |url: &str| client.get(url).bearer_auth(&token);
    let post = || client.post(&url).bearer_auth(&token);
    let unauthorized = client.get(&url).send().await.unwrap();
    assert_eq!(unauthorized.status(), StatusCode::UNAUTHORIZED);
    assert!(!unauthorized.headers().contains_key(INSTANCE));
    let wrong_host = get(&url).header("host", "localhost").send().await.unwrap();
    assert_eq!(wrong_host.status(), StatusCode::NOT_FOUND);
    assert!(!wrong_host.headers().contains_key(INSTANCE));
    let list = get(&url).send().await.unwrap();
    let instance = list.headers()[INSTANCE].clone();
    assert_eq!(list.headers()["cache-control"], "no-store");
    assert_eq!(list.json::<Value>().await.unwrap(), json!([]));
    assert_eq!(
        post().body(" ".repeat(4097)).send().await.unwrap().status(),
        StatusCode::PAYLOAD_TOO_LARGE
    );
    assert_eq!(
        post()
            .json(&json!({"kind":"check", "extra":true}))
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::BAD_REQUEST
    );
    let streamed = reqwest::Body::wrap_stream(tokio_stream::iter([
        Ok::<_, std::io::Error>(vec![b'x'; 4096]),
        Ok(vec![b'x']),
    ]));
    assert_eq!(
        get(&url)
            .header("transfer-encoding", "chunked")
            .body(streamed)
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::PAYLOAD_TOO_LARGE
    );
    assert_eq!(
        client
            .head(&url)
            .bearer_auth(&token)
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::NOT_FOUND
    );
    let sse_url = format!("{url}/events");
    let open_events = || async {
        let response = get(&sse_url).send().await.unwrap();
        assert_eq!(response.headers()[INSTANCE], instance);
        assert_eq!(
            response.headers()["content-type"],
            "text/event-stream; charset=utf-8"
        );
        Events {
            response,
            pending: Vec::new(),
        }
    };
    let mut events = open_events().await;
    assert_eq!(events.next().await, json!({"type":"snapshot","runs":[]}));
    let submitted = post().json(&json!({"kind":"check"})).send().await.unwrap();
    assert_eq!(submitted.status(), StatusCode::ACCEPTED);
    let id = submitted.json::<Value>().await.unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_eq!(
        post()
            .json(&json!({"kind":"check"}))
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::CONFLICT
    );
    assert_eq!(events.next().await["run"]["status"], "queued");
    assert_eq!(events.next().await["run"]["status"], "running");
    let mut log = String::new();
    while !log.contains("testing an active check") {
        let event = events.next().await;
        assert_eq!(event["type"], "run.log");
        assert_eq!(event["id"], id);
        log.push_str(event["chunk"].as_str().unwrap());
    }
    drop(events);
    fs::write(repo.join("finish"), "").unwrap();
    let result = timeout(Duration::from_secs(10), async {
        loop {
            let res = get(&format!("{url}/{id}")).send().await.unwrap();
            assert_eq!(res.headers()[INSTANCE], instance);
            assert!(
                res.headers()["x-kipivo-run-log-sequence"]
                    .to_str()
                    .unwrap()
                    .parse::<u64>()
                    .unwrap()
                    > 0
            );
            let detail = res.json::<Value>().await.unwrap();
            if detail["status"] == "succeeded" {
                break detail;
            }
            assert_ne!(detail["status"], "failed", "{detail:?}");
            sleep(Duration::from_millis(15)).await;
        }
    })
    .await
    .unwrap();
    assert!(result["logs"].as_str().unwrap().contains("complete"));
    let mut reconnected = open_events().await;
    let snapshot = reconnected.next().await;
    assert_eq!(snapshot["type"], "snapshot");
    assert_eq!(snapshot["runs"][0]["id"], id);
    assert_eq!(snapshot["runs"][0]["status"], "succeeded");
    #[cfg(unix)]
    {
        stop(&mut runner).await;
        assert!(!home.join("runner.json").exists());
        let (mut replacement, url, token) = start(repo, &home).await;
        let list = client.get(url).bearer_auth(token).send().await.unwrap();
        assert_ne!(list.headers()[INSTANCE], instance);
        assert_eq!(list.json::<Value>().await.unwrap()[0]["id"], id);
        fs::remove_file(home.join("runner.json")).unwrap();
        stop(&mut replacement).await;
    }
}
