use crate::{history, schema, RunDetails, RunSummary, RunnerEvent};
use anyhow::{anyhow, Context};
use rusqlite::{params, Connection, ErrorCode, OptionalExtension};
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use thiserror::Error;
use tokio::sync::broadcast;
use uuid::Uuid;

const LOG_LIMIT: usize = 256 * 1024;
const MAX_SUBSCRIBERS: usize = 32;
// The executor reads 8 KiB at a time. Lagging subscribers reconnect for a fresh snapshot.
const EVENT_CAPACITY: usize = 128;

#[derive(Debug, Error)]
pub enum StoreError {
    #[error("a check is already running")]
    ActiveRun,
    #[error("invalid runner state transition")]
    InvalidTransition,
    #[error(transparent)]
    Database(#[from] rusqlite::Error),
}

struct ActiveLog {
    id: String,
    seq: u64,
    bytes: usize,
    truncated: bool,
}

struct Writer {
    db: Connection,
    _lock: Connection,
    active: Option<ActiveLog>,
}

#[derive(Clone)]
pub struct RunStore {
    writer: Arc<Mutex<Writer>>,
    events: broadcast::Sender<RunnerEvent>,
}

pub type Subscription = (RunnerEvent, broadcast::Receiver<RunnerEvent>);

impl RunStore {
    pub fn open_read_write(home: &Path) -> Result<Self, String> {
        Self::open(home).map_err(|e| e.to_string())
    }

    fn open(home: &Path) -> anyhow::Result<Self> {
        kipivo::ensure_private_home(home).map_err(anyhow::Error::msg)?;
        let lock = Connection::open(home.join("runner.lock.sqlite"))?;
        lock.busy_timeout(Duration::ZERO)?;
        if let Err(e) = lock.execute_batch("BEGIN IMMEDIATE") {
            if e.sqlite_error_code() == Some(ErrorCode::DatabaseBusy) {
                return Err(anyhow!(
                    "A Kipivo runner is already using this state directory."
                ));
            }
            return Err(e.into());
        }
        let mut db =
            Connection::open(home.join(schema::FILE)).context("Could not open runs database")?;
        schema::prepare(&mut db)?;
        db.execute(
            "UPDATE runs SET status = 'failed', error = 'interrupted', finishedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE status IN ('queued', 'running')",
            [],
        )?;
        Ok(Self {
            writer: Arc::new(Mutex::new(Writer {
                db,
                _lock: lock,
                active: None,
            })),
            events: broadcast::channel(EVENT_CAPACITY).0,
        })
    }

    fn writer(&self) -> MutexGuard<'_, Writer> {
        self.writer.lock().expect("runner writer mutex poisoned")
    }

    pub fn list(&self) -> Result<Vec<RunSummary>, String> {
        history::list(&self.writer().db).map_err(|e| e.to_string())
    }

    pub fn get(&self, id: &str) -> Result<Option<(RunDetails, u64)>, String> {
        history::get(&self.writer().db, id).map_err(|e| e.to_string())
    }

    pub fn subscribe(&self) -> Result<Option<Subscription>, String> {
        // Hold the writer guard across the snapshot and subscription. No commit/event
        // can slip between them or exceed the subscriber cap with simultaneous requests.
        let writer = self.writer();
        if self.events.receiver_count() >= MAX_SUBSCRIBERS {
            return Ok(None);
        }
        let runs = history::list(&writer.db).map_err(|e| e.to_string())?;
        Ok(Some((
            RunnerEvent::Snapshot { runs },
            self.events.subscribe(),
        )))
    }

    fn publish(&self, event: RunnerEvent) {
        let _ = self.events.send(event);
    }

    pub fn submit(&self) -> Result<String, StoreError> {
        let mut writer = self.writer();
        if writer.active.is_some() {
            return Err(StoreError::ActiveRun);
        }
        let id = Uuid::new_v4().to_string();
        let run = writer.db.query_row(
            &format!(
                "INSERT INTO runs (id, status, createdAt)
                VALUES (?1, 'queued', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) RETURNING {}",
                schema::FIELDS
            ),
            [&id],
            history::summary,
        )?;
        writer.active = Some(ActiveLog {
            id: id.clone(),
            seq: 0,
            bytes: 0,
            truncated: false,
        });
        self.publish(RunnerEvent::Updated { run });
        Ok(id)
    }

    pub fn start(&self, id: &str) -> Result<(), StoreError> {
        let writer = self.writer();
        let run = writer.db.query_row(
            &format!("UPDATE runs SET status = 'running', startedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                      WHERE id = ?1 AND status = 'queued' RETURNING {}", schema::FIELDS),
            [id], history::summary,
        ).optional()?.ok_or(StoreError::InvalidTransition)?;
        self.publish(RunnerEvent::Updated { run });
        Ok(())
    }

    pub fn append_log(&self, id: &str, text: &str) -> Result<(), StoreError> {
        let mut writer = self.writer();
        let Writer { db, active, .. } = &mut *writer;
        let state = active
            .as_mut()
            .filter(|s| s.id == id)
            .ok_or(StoreError::InvalidTransition)?;
        if text.is_empty() || state.truncated {
            return Ok(());
        }
        let end = text.floor_char_boundary((LOG_LIMIT - state.bytes).min(text.len()));
        let truncated = end < text.len();
        let seq = state.seq + 1;
        let chunk = &text[..end];
        let tx = db.transaction()?;
        tx.execute(
            "INSERT INTO run_log_chunks (runId, seq, chunk) VALUES (?1, ?2, ?3)",
            params![id, seq, chunk],
        )?;
        let update = if truncated {
            Some(tx.query_row(
                &format!(
                    "UPDATE runs SET logTruncated = 1 WHERE id = ?1 RETURNING {}",
                    schema::FIELDS
                ),
                [id],
                history::summary,
            )?)
        } else {
            None
        };
        tx.commit()?;
        state.seq = seq;
        state.bytes += end;
        state.truncated = truncated;
        self.publish(RunnerEvent::Log {
            id: id.to_owned(),
            seq,
            chunk: chunk.to_owned(),
            truncated,
        });
        if let Some(run) = update {
            self.publish(RunnerEvent::Updated { run });
        }
        Ok(())
    }

    pub fn finish(
        &self,
        id: &str,
        exit_code: Option<i32>,
        error: Option<&str>,
    ) -> Result<(), StoreError> {
        let mut writer = self.writer();
        let status = if exit_code == Some(0) && error.is_none() {
            "succeeded"
        } else {
            "failed"
        };
        let run = writer.db.query_row(
            &format!("UPDATE runs SET status = ?2, exitCode = ?3, error = ?4,
                             finishedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                      WHERE id = ?1 AND (status = 'running' OR (status = 'queued' AND ?2 = 'failed'))
                      RETURNING {}", schema::FIELDS),
            params![id, status, exit_code, error], history::summary,
        ).optional()?.ok_or(StoreError::InvalidTransition)?;
        writer.active = None;
        self.publish(RunnerEvent::Updated { run });
        Ok(())
    }
}
