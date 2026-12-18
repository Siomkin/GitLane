//! Cross-platform `gitlane` command-line launcher installer (`status`,
//! `install`, `uninstall`). Desktop-only so `src-tauri/src/git/` stays
//! Tauri-free and the headless `gitlane-agent` build is untouched.

pub(crate) mod shim;
#[cfg(unix)]
mod unix;
#[cfg(target_os = "windows")]
mod windows;

use serde::Serialize;

/// Installation state of the `gitlane` command-line launcher.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CliLauncherState {
    /// Owned launcher is installed and points at the current executable.
    Installed,
    /// No file exists at the target launcher path.
    NotInstalled,
    /// Owned launcher exists but targets a different executable path.
    NeedsUpdate,
    /// An unmanaged file (missing GitLane's ownership marker) occupies the target path.
    Conflict,
}

/// Live status of the `gitlane` CLI launcher returned over IPC and emitted on
/// `CLI_LAUNCHER_CHANGED`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliLauncherStatus {
    pub state: CliLauncherState,
    /// Command name (`gitlane` in release builds, `gitlane-dev` in debug builds).
    pub command: String,
    /// Full filesystem path where the launcher is (or would be) installed.
    pub path: String,
    /// Resolved executable path that the launcher invokes.
    pub target: String,
    /// Whether the launcher's parent directory is present on the user's `PATH`.
    pub on_path: bool,
    /// Optional shell snippet to add the launcher directory to `PATH` when `on_path` is false.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path_hint: Option<String>,
}

/// Inspect the current CLI launcher state without modifying disk.
pub fn status() -> Result<CliLauncherStatus, String> {
    #[cfg(unix)]
    {
        unix::status()
    }
    #[cfg(target_os = "windows")]
    {
        windows::status()
    }
}

/// Install or update the GitLane-owned CLI launcher.
pub fn install() -> Result<CliLauncherStatus, String> {
    #[cfg(unix)]
    {
        unix::install()
    }
    #[cfg(target_os = "windows")]
    {
        windows::install()
    }
}

/// Remove the GitLane-owned CLI launcher (refusing to delete unmanaged files).
pub fn uninstall() -> Result<CliLauncherStatus, String> {
    #[cfg(unix)]
    {
        unix::uninstall()
    }
    #[cfg(target_os = "windows")]
    {
        windows::uninstall()
    }
}
