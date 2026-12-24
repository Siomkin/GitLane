//! The app-data directory and the JSON settings files GitLane keeps in it.
//!
//! Each store owns its file name, defaults and migrations; this module owns only
//! how those files are read and written, so no store can mistake a damaged file
//! for an empty one and then save over it.

use std::io::{ErrorKind, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::de::DeserializeOwned;

/// The per-app data dir (e.g.
/// `~/Library/Application Support/space.gitlane.desktop/`).
///
/// Split from the stores' readers and writers so they take a plain directory:
/// `AppHandle::path()` resolves to the developer's real Application Support
/// even under `tauri::test`'s mock runtime, so a test driven through the handle
/// would read and write their own config rather than a temp dir.
#[cfg(feature = "desktop")]
pub(crate) fn data_dir<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;

    app.path()
        .app_data_dir()
        .map_err(|e| format!("failed to resolve app data dir: {e}"))
}

/// The JSON at `path`, or the default when there is no such file.
///
/// Anything else that stops the read is an error, so a read-modify-write caller
/// can use `?` and never save a default over data it could not see.
pub(crate) fn read_json<T: DeserializeOwned + Default>(path: &Path) -> Result<T, String> {
    let cause = match std::fs::read(path) {
        Ok(bytes) => match serde_json::from_slice(&bytes) {
            Ok(value) => return Ok(value),
            // Position only: serde quotes the offending value in its message.
            Err(e) => format!("invalid data at line {} column {}", e.line(), e.column()),
        },
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(T::default()),
        Err(e) => e.to_string(),
    };
    Err(format!(
        "Couldn't read {}: {cause}. Fix or remove the file, then try again.",
        path.display()
    ))
}

/// Write `json` to `path` via a unique temp file + rename — atomic on one
/// filesystem, so a crash mid-write or concurrent save/reset can never leave a
/// half-written config behind or collide on a shared `.tmp` path. The file is
/// readable by its owner only on Unix.
pub(crate) fn write_atomically(path: &Path, json: &str, what: &str) -> Result<(), String> {
    static NEXT_TMP_ID: AtomicU64 = AtomicU64::new(0);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("failed to create app data dir: {e}"))?;
    }
    let seq = NEXT_TMP_ID.fetch_add(1, Ordering::Relaxed);
    let tmp = path.with_extension(format!("json.{}.{seq}.tmp", std::process::id()));
    write_private(&tmp, json.as_bytes())
        .map_err(|e| format!("failed to write {what}: {e}"))
        .and_then(|()| {
            std::fs::rename(&tmp, path).map_err(|e| format!("failed to save {what}: {e}"))
        })
        .inspect_err(|_| {
            let _ = std::fs::remove_file(&tmp);
        })
}

fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(path)?;
    // `mode` applies only on creation; a leftover temp file keeps its own.
    #[cfg(unix)]
    file.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
    file.write_all(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::PrivateTempDir;

    #[test]
    fn only_a_missing_file_reads_as_the_default() {
        let tmp = PrivateTempDir::new("app-data-read");
        let path = tmp.path().join("list.json");
        assert_eq!(read_json::<Vec<u32>>(&path), Ok(Vec::new()));

        std::fs::write(&path, "[1, 2]").unwrap();
        assert_eq!(read_json::<Vec<u32>>(&path), Ok(vec![1, 2]));

        for damaged in ["", "[1, 2", r#"["hunter2"]"#] {
            std::fs::write(&path, damaged).unwrap();
            let error = read_json::<Vec<u32>>(&path).unwrap_err();
            assert!(error.contains("list.json"), "{error}");
            assert!(error.contains("Fix or remove"), "{error}");
            assert!(!error.contains("hunter2"), "{error}");
        }

        // A directory in the way is unreadable, not missing.
        assert!(read_json::<Vec<u32>>(tmp.path()).is_err());
    }

    #[test]
    fn a_write_creates_the_dir_replaces_the_file_and_is_owner_only() {
        let tmp = PrivateTempDir::new("app-data-write");
        let path = tmp.path().join("new").join("list.json");
        write_atomically(&path, "[1]", "list").unwrap();
        write_atomically(&path, "[2]", "list").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "[2]");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600, "settings files must be owner-only");
        }
    }

    #[test]
    fn a_failed_rename_leaves_no_temp_file() {
        let tmp = PrivateTempDir::new("app-data-rename");
        // A non-empty directory at the target makes the rename fail.
        let path = tmp.path().join("list.json");
        std::fs::create_dir_all(path.join("child")).unwrap();
        let error = write_atomically(&path, "[]", "list").unwrap_err();
        assert!(error.contains("failed to save list"), "{error}");
        assert_eq!(std::fs::read_dir(tmp.path()).unwrap().count(), 1);
    }
}
