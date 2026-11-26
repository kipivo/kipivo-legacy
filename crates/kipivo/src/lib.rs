#[cfg(feature = "client")]
mod auth;
#[cfg(feature = "client")]
mod connection;
#[cfg(windows)]
mod windows;

#[cfg(feature = "client")]
pub use auth::*;
#[cfg(feature = "client")]
pub use connection::{RunnerClient, RunnerConnection};

#[cfg(any(unix, feature = "client"))]
use std::fs;
use std::path::{Path, PathBuf};

pub fn default_home() -> PathBuf {
    if let Some(home) = std::env::var_os("KIPIVO_HOME").filter(|value| !value.is_empty()) {
        return home.into();
    }
    std::env::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".kipivo")
}

#[cfg(windows)]
pub fn ensure_private_home(home: &Path) -> Result<(), String> {
    windows::ensure_private_home(home).map_err(|err| format!("Could not secure KIPIVO_HOME: {err}"))
}

#[cfg(unix)]
pub fn ensure_private_home(home: &Path) -> Result<(), String> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    builder.mode(0o700);
    builder
        .create(home)
        .map_err(|e| format!("Could not create KIPIVO_HOME: {e}"))?;
    let state = fs::symlink_metadata(home).map_err(|e| e.to_string())?;
    if !state.is_dir() {
        return Err("KIPIVO_HOME must be a private directory.".into());
    }
    if state.permissions().mode() & 0o777 != 0o700 {
        return Err("KIPIVO_HOME must be a private directory with permissions 0700.".into());
    }
    Ok(())
}

/// Atomically replace a state file. Set the private mode before writing any secrets.
#[cfg(feature = "client")]
fn write_private_json(
    home: &Path,
    name: &str,
    value: &impl serde::Serialize,
) -> Result<(), String> {
    use std::io::Write;
    use uuid::Uuid;
    let temporary = home.join(format!("{name}-{}.tmp", Uuid::new_v4()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(&temporary)
        .map_err(|e| format!("Could not create {name} file: {e}"))?;
    let write = || -> std::io::Result<()> {
        #[cfg(windows)]
        windows::ensure_private_acl(&temporary)?;
        serde_json::to_writer_pretty(&mut file, value)?;
        file.write_all(b"\n")?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, home.join(format!("{name}.json")))
    };
    if let Err(err) = write() {
        let _ = fs::remove_file(&temporary);
        return Err(format!("Could not save {name}: {err}"));
    }
    Ok(())
}
