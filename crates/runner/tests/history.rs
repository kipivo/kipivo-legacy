use kipivo_runner::{RunStore, RunnerEvent, RunnerHistory, StoreError};
use rusqlite::Connection;
use serde_json::json;
#[cfg(unix)]
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::{tempdir, TempDir};

const OLD_RUNS: &str = "CREATE TABLE runs (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'check', status TEXT NOT NULL,
    createdAt TEXT NOT NULL, startedAt TEXT, finishedAt TEXT, exitCode INTEGER, error TEXT,
    logTruncated INTEGER NOT NULL DEFAULT 0, logs TEXT NOT NULL DEFAULT ''
);";

fn home() -> (TempDir, PathBuf) {
    let dir = tempdir().unwrap();
    let home = dir.path().join("state #%");
    (dir, home)
}

fn private_home(home: &Path) {
    kipivo::ensure_private_home(home).unwrap();
}

#[test]
fn migrates_both_inline_log_schemas_and_keeps_tie_order_and_nulls() {
    for version in [0, 1] {
        let (_dir, home) = home();
        private_home(&home);
        let db = Connection::open(home.join("runs.sqlite")).unwrap();
        db.execute_batch(OLD_RUNS).unwrap();
        db.execute(
            "INSERT INTO runs (id, status, createdAt, logs) VALUES ('older', 'failed', 'same', ?1)",
            ["\0日本語"],
        )
        .unwrap();
        db.execute(
            "INSERT INTO runs (id, status, createdAt) VALUES ('newer', 'failed', 'same')",
            [],
        )
        .unwrap();
        db.pragma_update(None, "user_version", version).unwrap();
        let reader = RunnerHistory::new(&home);
        assert!(reader.list().unwrap_err().contains("needs migration"));

        let store = RunStore::open_read_write(&home).unwrap();
        assert_eq!(
            store
                .list()
                .unwrap()
                .iter()
                .map(|r| r.id.as_str())
                .collect::<Vec<_>>(),
            vec!["newer", "older"]
        );
        let (detail, seq) = store.get("older").unwrap().unwrap();
        assert_eq!(seq, 1);
        assert_eq!(
            serde_json::to_value(&detail).unwrap(),
            json!({
                "id": "older", "kind": "check", "status": "failed", "createdAt": "same",
                "startedAt": null, "finishedAt": null, "exitCode": null, "error": null,
                "logTruncated": false, "logs": "\0日本語",
            })
        );
        assert_eq!(reader.get("older").unwrap().unwrap(), detail);
        assert_eq!(store.get("newer").unwrap().unwrap().1, 0);
        assert_eq!(
            db.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
                .unwrap(),
            2
        );
        assert_eq!(
            db.query_row("PRAGMA journal_mode", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "wal"
        );
    }
}

#[test]
fn leaves_unrecognized_and_future_databases_unchanged() {
    for version in [0, 77] {
        let (_dir, home) = home();
        private_home(&home);
        let db = Connection::open(home.join("runs.sqlite")).unwrap();
        db.execute_batch(
            "CREATE TABLE runs (id TEXT PRIMARY KEY, logs TEXT);
            INSERT INTO runs VALUES ('old', 'saved');",
        )
        .unwrap();
        db.pragma_update(None, "user_version", version).unwrap();
        assert!(RunStore::open_read_write(&home).is_err());
        assert!(RunnerHistory::new(&home).list().is_err());
        assert_eq!(
            db.query_row("SELECT logs FROM runs", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "saved"
        );
        assert_eq!(
            db.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))
                .unwrap(),
            version
        );
        assert_eq!(
            db.query_row("PRAGMA journal_mode", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "delete"
        );
        assert!(db.prepare("SELECT * FROM run_log_chunks").is_err());
    }
}

#[test]
fn reads_committed_wal_while_host_lock_and_write_transaction_are_open() {
    let (_dir, home) = home();
    let reader = RunnerHistory::new(&home);
    assert!(reader.list().unwrap().is_empty());
    assert!(reader.get("missing").unwrap().is_none());
    assert!(!home.exists());
    let store = RunStore::open_read_write(&home).unwrap();
    assert!(RunStore::open_read_write(&home)
        .err()
        .unwrap()
        .contains("already using"));
    let id = store.submit().unwrap();
    store.start(&id).unwrap();
    store.append_log(&id, "one\0").unwrap();
    store.append_log(&id, "猫").unwrap();
    let db = Connection::open(home.join("runs.sqlite")).unwrap();
    db.execute_batch("BEGIN IMMEDIATE; UPDATE runs SET status = 'failed'")
        .unwrap();
    let detail = reader.get(&id).unwrap().unwrap();
    assert_eq!(detail.summary.status, "running");
    assert_eq!(detail.logs, "one\0猫");
    db.execute_batch("ROLLBACK").unwrap();
    drop(store);
    let restarted = RunStore::open_read_write(&home).unwrap();
    let (detail, seq) = restarted.get(&id).unwrap().unwrap();
    assert_eq!(detail.summary.error.as_deref(), Some("interrupted"));
    assert_eq!(detail.summary.status, "failed");
    assert!(detail.summary.finished_at.is_some_and(|t| t.len() == 24));
    assert_eq!(seq, 2);
    assert!(restarted.submit().is_ok());
}

#[test]
fn publishes_committed_changes_and_truncates_at_a_character_boundary() {
    let (_dir, home) = home();
    let store = RunStore::open_read_write(&home).unwrap();
    let (snapshot, mut events) = store.subscribe().unwrap().unwrap();
    assert_eq!(
        serde_json::to_value(snapshot).unwrap(),
        json!({"type":"snapshot","runs":[]})
    );
    let id = store.submit().unwrap();
    assert!(matches!(store.submit(), Err(StoreError::ActiveRun)));
    assert!(store.finish(&id, Some(0), None).is_err());
    assert!(
        matches!(events.try_recv().unwrap(), RunnerEvent::Updated {run} if run.status == "queued")
    );
    store.start(&id).unwrap();
    assert!(store.start(&id).is_err());
    assert!(
        matches!(events.try_recv().unwrap(), RunnerEvent::Updated {run} if run.status == "running")
    );
    let first = "a".repeat(256 * 1024 - 1);
    store.append_log(&id, &first).unwrap();
    store.append_log(&id, "猫").unwrap();
    store.append_log(&id, "unreachable").unwrap();
    assert!(matches!(
        events.try_recv().unwrap(),
        RunnerEvent::Log {
            seq: 1,
            truncated: false,
            ..
        }
    ));
    assert_eq!(
        serde_json::to_value(events.try_recv().unwrap()).unwrap(),
        json!({
            "type":"run.log", "id":id, "seq":2, "chunk":"", "truncated":true,
        })
    );
    assert!(matches!(events.try_recv().unwrap(), RunnerEvent::Updated {run} if run.log_truncated));
    store.finish(&id, Some(0), None).unwrap();
    let (detail, seq) = store.get(&id).unwrap().unwrap();
    assert_eq!(detail.logs, first);
    assert!(detail.summary.log_truncated);
    assert_eq!(seq, 2);
    assert!(
        matches!(events.try_recv().unwrap(), RunnerEvent::Updated {run} if run == detail.summary)
    );
    assert!(store.append_log(&id, "too late").is_err());
}

#[test]
fn bounds_history_subscriptions_and_lagging_consumers() {
    let (_dir, home) = home();
    let store = RunStore::open_read_write(&home).unwrap();
    let mut stalled = (0..32)
        .map(|_| store.subscribe().unwrap().unwrap().1)
        .collect::<Vec<_>>();
    assert!(store.subscribe().unwrap().is_none());
    for _ in 0..48 {
        let id = store.submit().unwrap();
        store.start(&id).unwrap();
        store.finish(&id, Some(0), None).unwrap();
    }
    assert!(matches!(
        stalled[0].try_recv(),
        Err(tokio::sync::broadcast::error::TryRecvError::Lagged(_))
    ));
    stalled.pop();
    let (RunnerEvent::Snapshot { runs }, _receiver) = store.subscribe().unwrap().unwrap() else {
        panic!("expected snapshot")
    };
    assert_eq!(runs.len(), 20);
    assert_eq!(runs, store.list().unwrap());
}

#[cfg(unix)]
#[test]
fn rejects_public_and_symlinked_state_directories() {
    use std::os::unix::fs::{symlink, PermissionsExt};
    let (dir, home) = home();
    fs::create_dir(&home).unwrap();
    fs::set_permissions(&home, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(RunStore::open_read_write(&home).is_err());
    fs::set_permissions(&home, fs::Permissions::from_mode(0o700)).unwrap();
    let link = dir.path().join("symlink");
    symlink(&home, &link).unwrap();
    assert!(RunStore::open_read_write(&link).is_err());
}
