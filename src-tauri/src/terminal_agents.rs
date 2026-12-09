//! User-configurable terminal agents — the source of truth for the launchable
//! AI-CLI entries shown in the Terminal toolbar.
//!
//! Agents live in a JSON file under the app data dir (`terminal-agents.json`)
//! so the user can add, edit, reorder, hide, or remove them from Settings
//! without rebuilding. On load each agent's `available` flag is probed fresh
//! against PATH (missing binaries grey out in the toolbar). The file holds the
//! *editable* fields only ([`AgentEntry`]); `available` is computed, never
//! persisted — it would go stale the moment PATH changes.

mod agents;
mod defaults;
mod messages;
mod migrations;
mod probe;

pub use agents::{TerminalAgent, load, reset_to_defaults, save};
pub use messages::{CommitAgentMessages, load_messages, reset_messages_to_defaults, save_messages};
pub use probe::probe_available;

use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

/// The per-app data dir holding both configs — and `acp_agents`' config,
/// which shares this and [`write_atomically`]
/// (e.g. `~/Library/Application Support/space.gitlane.desktop/`).
///
/// Split from the readers and writers below so they take a plain directory:
/// `AppHandle::path()` resolves to the developer's real Application Support
/// even under `tauri::test`'s mock runtime, so a test driven through the handle
/// would read and write their own config rather than a temp dir.
pub(crate) fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("failed to resolve app data dir: {e}"))
}

/// Write `json` to `path` via a unique temp file + rename — atomic on one
/// filesystem, so a crash mid-write or concurrent save/reset can never leave a
/// half-written config behind or collide on a shared `.tmp` path.
pub(crate) fn write_atomically(path: &Path, json: &str, what: &str) -> Result<(), String> {
    static NEXT_TMP_ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("failed to create app data dir: {e}"))?;
    }
    let seq = NEXT_TMP_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = path.with_extension(format!("json.{}.{seq}.tmp", std::process::id()));
    fs::write(&tmp, json).map_err(|e| format!("failed to write {what}: {e}"))?;
    if let Err(err) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("failed to save {what}: {err}"));
    }
    Ok(())
}

#[cfg(test)]
mod tests;
