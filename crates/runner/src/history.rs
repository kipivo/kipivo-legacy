use crate::{schema, RunDetails, RunSummary};
use anyhow::{bail, Result};
use rusqlite::{Connection, OpenFlags, OptionalExtension, Row};
use std::path::PathBuf;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct RunnerHistory {
    home: PathBuf,
}

impl RunnerHistory {
    pub fn new(home: impl Into<PathBuf>) -> Self {
        Self { home: home.into() }
    }

    pub fn from_env() -> Self {
        Self::new(kipivo::default_home())
    }

    fn open_read_only(&self) -> Result<Option<Connection>> {
        let path = self.home.join(schema::FILE);
        if !path.try_exists()? {
            return Ok(None);
        }
        let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        db.busy_timeout(Duration::from_secs(5))?;
        let version = schema::version(&db)?;
        if version < schema::VERSION {
            bail!("Runs database schema version {version} needs migration by a Kipivo runner");
        }
        Ok(Some(db))
    }

    pub fn list(&self) -> Result<Vec<RunSummary>, String> {
        let Some(db) = self.open_read_only().map_err(|e| e.to_string())? else {
            return Ok(Vec::new());
        };
        list(&db).map_err(|e| e.to_string())
    }

    pub fn get(&self, id: &str) -> Result<Option<RunDetails>, String> {
        let Some(db) = self.open_read_only().map_err(|e| e.to_string())? else {
            return Ok(None);
        };
        get(&db, id)
            .map(|r| r.map(|(detail, _)| detail))
            .map_err(|e| e.to_string())
    }
}

pub(crate) fn summary(r: &Row<'_>) -> rusqlite::Result<RunSummary> {
    Ok(RunSummary {
        id: r.get(0)?,
        kind: r.get(1)?,
        status: r.get(2)?,
        created_at: r.get(3)?,
        started_at: r.get(4)?,
        finished_at: r.get(5)?,
        exit_code: r.get(6)?,
        error: r.get(7)?,
        log_truncated: r.get(8)?,
    })
}

pub(crate) fn list(db: &Connection) -> rusqlite::Result<Vec<RunSummary>> {
    let mut stmt = db.prepare_cached(&format!(
        "SELECT {} FROM runs ORDER BY createdAt DESC, rowid DESC LIMIT 20",
        schema::FIELDS
    ))?;
    let rows = stmt.query_map([], summary)?;
    rows.collect()
}

pub(crate) fn get(db: &Connection, id: &str) -> rusqlite::Result<Option<(RunDetails, u64)>> {
    // One statement pins the same WAL snapshot for metadata, logs and their cursor.
    db.prepare_cached(&format!(
        "SELECT {},
            COALESCE((SELECT group_concat(chunk, '' ORDER BY seq) FROM run_log_chunks WHERE runId = runs.id), ''),
            COALESCE((SELECT MAX(seq) FROM run_log_chunks WHERE runId = runs.id), 0)
         FROM runs WHERE id = ?1", schema::FIELDS,
    ))?.query_row([id], |r| Ok((RunDetails { summary: summary(r)?, logs: r.get(9)? }, r.get(10)?))).optional()
}
