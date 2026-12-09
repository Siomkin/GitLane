//! External editor registry CRUD and live executable probing.

use super::{CommandError, blocking};
use crate::external_editors::{self, EditorProbeResult, ExternalEditor};

/// All configured external editors (enabled + disabled), each probed fresh
/// against the login-shell PATH and built-in macOS `.app` bundle fallbacks.
#[tauri::command]
pub async fn external_editors_get(
    app: tauri::AppHandle,
) -> Result<Vec<ExternalEditor>, CommandError> {
    blocking(move || Ok::<_, CommandError>(external_editors::load(&app))).await
}

/// Persist the full external editor list atomically (`available` and
/// `resolvedPath` are ignored and recomputed on load).
#[tauri::command]
pub async fn external_editors_set(
    app: tauri::AppHandle,
    editors: Vec<ExternalEditor>,
) -> Result<(), CommandError> {
    blocking(move || external_editors::save(&app, &editors)).await
}

/// Reset the external editors config to the shipped defaults and return them
/// with availability probed.
#[tauri::command]
pub async fn external_editors_reset(
    app: tauri::AppHandle,
) -> Result<Vec<ExternalEditor>, CommandError> {
    blocking(move || external_editors::reset_to_defaults(&app)).await
}

/// Probe whether a single editor command's executable resolves on PATH or via
/// built-in macOS bundle fallbacks.
#[tauri::command]
pub async fn external_editor_probe(command: String) -> Result<EditorProbeResult, CommandError> {
    blocking(move || Ok::<_, CommandError>(external_editors::probe_command(&command))).await
}
