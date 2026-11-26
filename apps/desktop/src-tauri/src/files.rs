use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::State;
use uuid::Uuid;

const DB_FILE: &str = "desktop.sqlite";
const FILES_DIR: &str = "files";
const SCHEMA_VERSION: i32 = 1;
pub const MAX_LOCAL_FILE_BYTES: usize = 25 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFileRecord {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub stored_name: String,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportLocalFileInput {
    pub name: String,
    #[serde(default)]
    pub mime_type: String,
    pub content_base64: String,
}

pub struct LocalFileVault {
    home: PathBuf,
    write_lock: Mutex<()>,
}

impl LocalFileVault {
    pub fn new(home: impl Into<PathBuf>) -> Self {
        Self {
            home: home.into(),
            write_lock: Mutex::new(()),
        }
    }

    pub fn from_env() -> Self {
        Self::new(kipivo::default_home())
    }

    fn db_path(&self) -> PathBuf {
        self.home.join(DB_FILE)
    }

    fn files_dir(&self) -> PathBuf {
        self.home.join(FILES_DIR)
    }

    fn open_read_only(&self) -> Result<Option<Connection>, String> {
        let path = self.db_path();
        if !path.try_exists().map_err(|e| e.to_string())? {
            return Ok(None);
        }
        let db = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| format!("Could not open desktop database: {e}"))?;
        db.busy_timeout(Duration::from_secs(5))
            .map_err(|e| e.to_string())?;
        Ok(Some(db))
    }

    fn open_read_write(&self) -> Result<Connection, String> {
        kipivo::ensure_private_home(&self.home)?;
        ensure_private_subdir(&self.files_dir())?;
        let db = Connection::open(self.db_path())
            .map_err(|e| format!("Could not open desktop database: {e}"))?;
        db.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")
            .map_err(|e| e.to_string())?;
        let version: i32 = db
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .map_err(|e| e.to_string())?;
        if version > SCHEMA_VERSION {
            return Err(format!(
                "Unsupported desktop database schema version {version} (max supported: {SCHEMA_VERSION})."
            ));
        }
        if version < SCHEMA_VERSION {
            db.execute_batch(
                "CREATE TABLE IF NOT EXISTS local_files (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    mimeType TEXT NOT NULL,
                    sizeBytes INTEGER NOT NULL,
                    sha256 TEXT NOT NULL,
                    storedName TEXT NOT NULL UNIQUE,
                    createdAt TEXT NOT NULL
                );
                PRAGMA user_version = 1;",
            )
            .map_err(|e| format!("Could not initialize desktop database: {e}"))?;
        }
        let journal: String = db
            .query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))
            .map_err(|e| e.to_string())?;
        if journal != "wal" {
            return Err("Could not enable WAL for desktop database.".into());
        }
        Ok(db)
    }

    pub fn list(&self) -> Result<Vec<LocalFileRecord>, String> {
        let Some(db) = self.open_read_only()? else {
            return Ok(Vec::new());
        };
        let mut stmt = db
            .prepare(
                "SELECT id, name, mimeType, sizeBytes, sha256, storedName, createdAt
                 FROM local_files
                 ORDER BY createdAt DESC, rowid DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], map_record)
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        Ok(rows)
    }

    pub fn import(&self, input: ImportLocalFileInput) -> Result<LocalFileRecord, String> {
        let max_encoded = MAX_LOCAL_FILE_BYTES.div_ceil(3) * 4 + 4;
        if input.content_base64.len() > max_encoded {
            return Err(format!(
                "File exceeds the {} MiB local import limit.",
                MAX_LOCAL_FILE_BYTES / (1024 * 1024)
            ));
        }
        let bytes = STANDARD
            .decode(input.content_base64.trim())
            .map_err(|_| "Invalid file payload encoding.".to_string())?;
        if bytes.len() > MAX_LOCAL_FILE_BYTES {
            return Err(format!(
                "File exceeds the {} MiB local import limit.",
                MAX_LOCAL_FILE_BYTES / (1024 * 1024)
            ));
        }
        let display_name = sanitize_display_name(&input.name);
        let mime_type = sanitize_mime_type(&input.mime_type);
        let id = Uuid::new_v4().to_string();
        let stored_name = build_stored_name(&id, &display_name);
        let sha256: String = Sha256::digest(&bytes)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let size_bytes = bytes.len() as i64;

        let _guard = self.write_lock.lock().expect("local file vault poisoned");
        let db = self.open_read_write()?;
        let final_path = self.files_dir().join(&stored_name);
        write_private_blob(&self.files_dir(), &final_path, &bytes)?;

        let inserted = db.query_row(
            "INSERT INTO local_files (id, name, mimeType, sizeBytes, sha256, storedName, createdAt)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
             RETURNING id, name, mimeType, sizeBytes, sha256, storedName, createdAt",
            params![id, display_name, mime_type, size_bytes, sha256, stored_name],
            map_record,
        );
        match inserted {
            Ok(record) => Ok(record),
            Err(error) => {
                let _ = fs::remove_file(&final_path);
                Err(format!("Could not record imported file: {error}"))
            }
        }
    }

    pub fn delete(&self, id: &str) -> Result<bool, String> {
        if Uuid::try_parse(id).is_err() {
            return Err("Invalid file ID.".into());
        }
        let _guard = self.write_lock.lock().expect("local file vault poisoned");
        let Some(db) = self.open_read_only()? else {
            return Ok(false);
        };
        drop(db);
        let db = self.open_read_write()?;
        let stored_name: Option<String> = db
            .query_row(
                "DELETE FROM local_files WHERE id = ?1 RETURNING storedName",
                [id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Could not delete local file metadata: {e}"))?;
        let Some(stored_name) = stored_name else {
            return Ok(false);
        };
        let path = self.files_dir().join(stored_name);
        match fs::remove_file(&path) {
            Err(err) if err.kind() != std::io::ErrorKind::NotFound => {
                return Err(format!("Could not remove stored file: {err}"));
            }
            _ => {}
        }
        Ok(true)
    }
}

fn map_record(row: &rusqlite::Row<'_>) -> rusqlite::Result<LocalFileRecord> {
    let size: i64 = row.get(3)?;
    Ok(LocalFileRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        mime_type: row.get(2)?,
        size_bytes: u64::try_from(size).unwrap_or(0),
        sha256: row.get(4)?,
        stored_name: row.get(5)?,
        created_at: row.get(6)?,
    })
}

fn sanitize_display_name(raw: &str) -> String {
    let leaf = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or_default()
        .trim()
        .trim_start_matches('.');
    let cleaned: String = leaf
        .chars()
        .filter(|ch| !ch.is_control())
        .take(255)
        .collect();
    if cleaned.is_empty() {
        "untitled".to_string()
    } else {
        cleaned
    }
}

fn sanitize_mime_type(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > 128
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'/' | b'-' | b'.' | b'+'))
    {
        "application/octet-stream".to_string()
    } else {
        trimmed.to_ascii_lowercase()
    }
}

fn build_stored_name(id: &str, display_name: &str) -> String {
    let ext = Path::new(display_name)
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| {
            value
                .chars()
                .filter(|ch| ch.is_ascii_alphanumeric())
                .take(16)
                .collect::<String>()
                .to_ascii_lowercase()
        })
        .unwrap_or_default();
    if ext.is_empty() {
        id.to_string()
    } else {
        format!("{id}.{ext}")
    }
}

fn ensure_private_subdir(dir: &Path) -> Result<(), String> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder
        .create(dir)
        .map_err(|e| format!("Could not create local files directory: {e}"))
}

fn write_private_blob(dir: &Path, final_path: &Path, bytes: &[u8]) -> Result<(), String> {
    let temp = dir.join(format!(".import-{}.tmp", Uuid::new_v4()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(&temp)
        .map_err(|e| format!("Could not stage imported file: {e}"))?;
    let write = || -> std::io::Result<()> {
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, final_path)
    };
    if let Err(error) = write() {
        let _ = fs::remove_file(&temp);
        return Err(format!("Could not save imported file: {error}"));
    }
    Ok(())
}

#[tauri::command(async)]
pub fn list_local_files(vault: State<'_, LocalFileVault>) -> Result<Vec<LocalFileRecord>, String> {
    vault.list()
}

#[tauri::command(async)]
pub fn import_local_file(
    vault: State<'_, LocalFileVault>,
    input: ImportLocalFileInput,
) -> Result<LocalFileRecord, String> {
    vault.import(input)
}

#[tauri::command(async)]
pub fn delete_local_file(vault: State<'_, LocalFileVault>, id: String) -> Result<bool, String> {
    vault.delete(&id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::Manager;

    #[test]
    fn imports_lists_and_deletes_local_files_in_home_sqlite() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("kipivo");
        let app = tauri::test::mock_app();
        app.manage(LocalFileVault::new(&home));

        assert!(list_local_files(app.state()).unwrap().is_empty());
        assert!(!home.exists());

        let record = import_local_file(
            app.state(),
            ImportLocalFileInput {
                name: "../../notes/hello.txt".into(),
                mime_type: "text/plain".into(),
                content_base64: STANDARD.encode(b"hello kipivo"),
            },
        )
        .unwrap();

        assert_eq!(record.name, "hello.txt");
        assert_eq!(record.mime_type, "text/plain");
        assert_eq!(record.size_bytes, 12);
        assert!(record.stored_name.ends_with(".txt"));
        assert!(home.join(DB_FILE).is_file());
        assert_eq!(
            fs::read(home.join(FILES_DIR).join(&record.stored_name)).unwrap(),
            b"hello kipivo"
        );

        let listed = list_local_files(app.state()).unwrap();
        assert_eq!(listed, vec![record.clone()]);

        assert!(delete_local_file(app.state(), record.id.clone()).unwrap());
        assert!(!home.join(FILES_DIR).join(&record.stored_name).exists());
        assert!(list_local_files(app.state()).unwrap().is_empty());
        assert!(!delete_local_file(app.state(), record.id).unwrap());
    }

    #[test]
    fn rejects_invalid_base64_and_invalid_ids() {
        let dir = tempfile::tempdir().unwrap();
        let vault = LocalFileVault::new(dir.path().join("kipivo"));
        assert!(vault
            .import(ImportLocalFileInput {
                name: "bad.bin".into(),
                mime_type: "".into(),
                content_base64: "%%%not-base64%%%".into(),
            })
            .is_err());
        assert!(vault.delete("not-a-uuid").is_err());
    }
}
