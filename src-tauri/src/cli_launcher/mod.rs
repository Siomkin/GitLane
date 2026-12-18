//! Cross-platform `gitlane` command-line launcher installer (`status`,
//! `install`, `uninstall`). Desktop-only so `src-tauri/src/git/` stays
//! Tauri-free and the headless `gitlane-agent` build is untouched.

pub(crate) mod shim;
#[cfg(unix)]
mod unix;
#[cfg(any(target_os = "windows", test))]
mod windows;

use std::sync::Mutex;

use serde::Serialize;

/// Serializes launcher status/install/uninstall operations across Settings IPC
/// and the macOS app menu so disk, registry, and emitted events stay ordered.
static LAUNCHER_LOCK: Mutex<()> = Mutex::new(());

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

fn with_launcher_lock<T>(op: impl FnOnce() -> T) -> T {
    let _guard = LAUNCHER_LOCK.lock().expect("cli_launcher lock poisoned");
    op()
}

fn status_unlocked() -> Result<CliLauncherStatus, String> {
    #[cfg(unix)]
    {
        unix::status()
    }
    #[cfg(target_os = "windows")]
    {
        windows::status()
    }
}

fn install_unlocked() -> Result<CliLauncherStatus, String> {
    #[cfg(unix)]
    {
        unix::install()
    }
    #[cfg(target_os = "windows")]
    {
        windows::install()
    }
}

fn uninstall_unlocked() -> Result<CliLauncherStatus, String> {
    #[cfg(unix)]
    {
        unix::uninstall()
    }
    #[cfg(target_os = "windows")]
    {
        windows::uninstall()
    }
}

/// Inspect the current CLI launcher state without modifying disk.
pub fn status() -> Result<CliLauncherStatus, String> {
    with_launcher_lock(status_unlocked)
}

/// Install or update the GitLane-owned CLI launcher, notifying `on_status`
/// while still holding the shared launcher lock so emitted events stay in
/// strict serialization order.
pub fn install_with_notify(
    on_status: impl FnOnce(&CliLauncherStatus),
) -> Result<CliLauncherStatus, String> {
    with_launcher_lock(|| {
        let result = install_unlocked();
        match &result {
            Ok(status) => on_status(status),
            Err(_) => {
                if let Ok(status) = status_unlocked() {
                    on_status(&status);
                }
            }
        }
        result
    })
}

/// Remove the GitLane-owned CLI launcher (refusing to delete unmanaged files),
/// notifying `on_status` while still holding the shared launcher lock.
pub fn uninstall_with_notify(
    on_status: impl FnOnce(&CliLauncherStatus),
) -> Result<CliLauncherStatus, String> {
    with_launcher_lock(|| {
        let result = uninstall_unlocked();
        match &result {
            Ok(status) => on_status(status),
            Err(_) => {
                if let Ok(status) = status_unlocked() {
                    on_status(&status);
                }
            }
        }
        result
    })
}
