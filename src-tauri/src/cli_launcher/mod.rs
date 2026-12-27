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
    /// Owned launcher is installed, current, and points at this executable.
    Installed,
    /// No file exists at the target launcher path.
    NotInstalled,
    /// Owned launcher exists but targets a different executable path, or was
    /// written by a version whose launcher differs.
    NeedsUpdate,
    /// An unmanaged file (missing GitLane's ownership marker) occupies the target path.
    Conflict,
}

/// Live status of the `gitlane` CLI launcher returned over IPC.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliLauncherStatus {
    pub state: CliLauncherState,
    /// Command name (`gitlane` in release builds, `gitlane-dev` in debug builds).
    pub command: String,
    /// Whether the launcher on disk starts this GitLane. Stays true under
    /// `needsUpdate` when only its contents are outdated.
    pub usable: bool,
    /// Full filesystem path where the launcher is (or would be) installed.
    pub path: String,
    /// Resolved executable path that the launcher invokes.
    pub target: String,
    /// Whether the launcher's parent directory is present on the user's `PATH`.
    pub on_path: bool,
    /// Optional shell snippet to add the launcher directory to `PATH` when `on_path` is false.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path_hint: Option<String>,
    /// Path of an unrelated executable earlier on `PATH` that takes precedence
    /// over this launcher, when installed and on `PATH`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shadowed_by: Option<String>,
}

impl CliLauncherStatus {
    /// Whether only the launcher's contents are outdated, so rewriting it changes
    /// nothing the user chose. One that starts another copy of GitLane stays as
    /// is, and on Windows so does one whose `PATH` entry the user removed:
    /// installing would add it back.
    fn can_refresh(&self) -> bool {
        self.state == CliLauncherState::NeedsUpdate && self.usable && (cfg!(unix) || self.on_path)
    }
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

/// Install or update the GitLane-owned CLI launcher under the shared lock.
pub fn install() -> Result<CliLauncherStatus, String> {
    with_launcher_lock(install_unlocked)
}

/// Rewrite an installed launcher that an earlier version wrote, so an app update
/// does not leave the user an Update button to press. After a failure that button
/// stays in Settings.
pub fn refresh_outdated() {
    let refreshed = with_launcher_lock(|| {
        if status_unlocked()?.can_refresh() {
            install_unlocked()?;
        }
        Ok::<(), String>(())
    });
    if let Err(error) = refreshed {
        crate::log::warn!("could not refresh the gitlane launcher: {error}");
    }
}

/// Remove the GitLane-owned CLI launcher (refusing to delete unmanaged files)
/// under the shared lock.
pub fn uninstall() -> Result<CliLauncherStatus, String> {
    with_launcher_lock(uninstall_unlocked)
}
