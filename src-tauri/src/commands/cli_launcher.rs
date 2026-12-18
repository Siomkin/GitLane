//! Desktop `gitlane` CLI launcher status, install, and uninstall commands.

use tauri::AppHandle;

use super::{CommandError, blocking};
use crate::cli_launcher::{self, CliLauncherStatus};
use crate::events::{CLI_LAUNCHER_CHANGED, CliLauncherChangedEvent, emit};

/// Inspect the current `gitlane` CLI launcher status without modifying disk.
#[tauri::command]
pub async fn cli_launcher_status() -> Result<CliLauncherStatus, CommandError> {
    blocking(cli_launcher::status).await
}

/// Install or update the GitLane-owned `gitlane` CLI launcher on `PATH`.
#[tauri::command]
pub async fn cli_launcher_install(app: AppHandle) -> Result<CliLauncherStatus, CommandError> {
    blocking(move || {
        cli_launcher::install_with_notify(|status| {
            emit(
                &app,
                CLI_LAUNCHER_CHANGED,
                CliLauncherChangedEvent {
                    status: status.clone(),
                },
            );
        })
    })
    .await
}

/// Remove the GitLane-owned `gitlane` CLI launcher (refusing to delete
/// unmanaged files).
#[tauri::command]
pub async fn cli_launcher_uninstall(app: AppHandle) -> Result<CliLauncherStatus, CommandError> {
    blocking(move || {
        cli_launcher::uninstall_with_notify(|status| {
            emit(
                &app,
                CLI_LAUNCHER_CHANGED,
                CliLauncherChangedEvent {
                    status: status.clone(),
                },
            );
        })
    })
    .await
}
