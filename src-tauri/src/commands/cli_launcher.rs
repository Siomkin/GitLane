//! Desktop `gitlane` CLI launcher status, install, and uninstall commands.

use super::{CommandError, blocking};
use crate::cli_launcher::{self, CliLauncherStatus};

/// Inspect the current `gitlane` CLI launcher status without modifying disk.
#[tauri::command]
pub async fn cli_launcher_status() -> Result<CliLauncherStatus, CommandError> {
    blocking(cli_launcher::status).await
}

/// Install or update the GitLane-owned `gitlane` CLI launcher on `PATH`.
#[tauri::command]
pub async fn cli_launcher_install() -> Result<CliLauncherStatus, CommandError> {
    blocking(cli_launcher::install).await
}

/// Remove the GitLane-owned `gitlane` CLI launcher (refusing to delete
/// unmanaged files).
#[tauri::command]
pub async fn cli_launcher_uninstall() -> Result<CliLauncherStatus, CommandError> {
    blocking(cli_launcher::uninstall).await
}
