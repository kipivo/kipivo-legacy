use anyhow::{bail, Result};
use rusqlite::{Connection, TransactionBehavior};

pub(crate) const FILE: &str = "runs.sqlite";
pub(crate) const VERSION: i32 = 2;
pub(crate) const FIELDS: &str =
    "id, kind, status, createdAt, startedAt, finishedAt, exitCode, error, logTruncated";

const CREATE_RUNS: &str = "CREATE TABLE runs (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'check', status TEXT NOT NULL,
    createdAt TEXT NOT NULL, startedAt TEXT, finishedAt TEXT, exitCode INTEGER,
    error TEXT, logTruncated INTEGER NOT NULL DEFAULT 0
)";
const CREATE_CHUNKS: &str = "CREATE TABLE run_log_chunks (
    runId TEXT NOT NULL REFERENCES runs(id), seq INTEGER NOT NULL, chunk TEXT NOT NULL,
    PRIMARY KEY (runId, seq)
)";

pub(crate) fn version(db: &Connection) -> Result<i32> {
    let version = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if !(0..=VERSION).contains(&version) {
        bail!("Unsupported runs database schema version {version} (max supported: {VERSION})");
    }
    Ok(version)
}

pub(crate) fn prepare(db: &mut Connection) -> Result<()> {
    db.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version = version(&tx)?;
    if version < VERSION {
        let (runs, chunks): (bool, bool) = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='runs'),
                    EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='run_log_chunks')",
            [], |r| Ok((r.get(0)?,r.get(1)?)),
        )?;
        match (version, runs, chunks) {
            (0, false, false) => {
                tx.execute_batch(CREATE_RUNS)?;
                tx.execute_batch(CREATE_CHUNKS)?;
            }
            (_, true, false) => {
                // Inline logs shipped under both versions 0 and 1.
                tx.prepare(&format!("SELECT {FIELDS}, logs FROM runs LIMIT 0"))?;
                tx.execute_batch(CREATE_CHUNKS)?;
                tx.execute_batch(
                    "INSERT INTO run_log_chunks (runId, seq, chunk)
                        SELECT id, 1, logs FROM runs WHERE length(CAST(logs AS BLOB)) > 0;
                     ALTER TABLE runs DROP COLUMN logs;",
                )?;
            }
            _ => bail!("Unexpected runs database schema for version {version}"),
        }
        tx.pragma_update(None, "user_version", VERSION)?;
    }
    tx.commit()?;
    let journal: String = db.query_row("PRAGMA journal_mode = WAL", [], |r| r.get(0))?;
    if journal != "wal" {
        bail!("Could not enable WAL for the runs database");
    }
    Ok(())
}
