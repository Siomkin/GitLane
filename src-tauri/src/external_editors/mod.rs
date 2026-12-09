//! User-configurable external editors (`external-editors.json`) and safe
//! direct process launching without shell interpolation.
//!
//! On load each editor's availability (`available` + optional `resolvedPath`)
//! is probed fresh against the login-shell PATH and built-in macOS `.app`
//! bundle CLI fallbacks; computed availability is never persisted to disk.

mod defaults;
pub mod launch;
mod probe;
pub mod template;

#[cfg_attr(
    not(test),
    expect(
        unused_imports,
        reason = "exposed helper for callers probing an ExternalEditor"
    )
)]
pub use probe::probe_editor;
pub use probe::{fallback_paths_for_command, probe_command};

use crate::terminal_agents::{data_dir, write_atomically};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::AppHandle;

/// Serializes `external-editors.json` writes so overlapping Save and Reset
/// requests never race or publish out-of-order config contents.
static WRITE_LOCK: Mutex<()> = Mutex::new(());

/// An external editor as it crosses the IPC boundary: the editable fields
/// plus the freshly probed `available` and optional `resolvedPath` fields
/// (computed on read, ignored on save).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalEditor {
    pub id: String,
    pub name: String,
    pub command: String,
    #[serde(default = "default_enabled")]
    pub enabled: bool,
    #[serde(default)]
    pub builtin: bool,
    #[serde(default)]
    pub available: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_path: Option<String>,
}

/// Live availability probe result for Settings ("Check" button).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EditorProbeResult {
    pub available: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_path: Option<String>,
}

impl EditorProbeResult {
    pub(super) fn unavailable() -> Self {
        Self {
            available: false,
            resolved_path: None,
        }
    }
}

pub(super) fn default_enabled() -> bool {
    true
}

/// The persisted subset of [`ExternalEditor`] — everything except the computed
/// `available` and `resolvedPath` fields.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct EditorEntry {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) command: String,
    #[serde(default = "default_enabled")]
    pub(super) enabled: bool,
    #[serde(default)]
    pub(super) builtin: bool,
}

impl From<&EditorEntry> for ExternalEditor {
    fn from(entry: &EditorEntry) -> Self {
        let probe = probe_command(&entry.command);
        ExternalEditor {
            id: entry.id.clone(),
            name: entry.name.clone(),
            command: entry.command.clone(),
            enabled: entry.enabled,
            builtin: entry.builtin,
            available: probe.available,
            resolved_path: probe.resolved_path,
        }
    }
}

impl From<&ExternalEditor> for EditorEntry {
    fn from(editor: &ExternalEditor) -> Self {
        EditorEntry {
            id: editor.id.clone(),
            name: editor.name.clone(),
            command: editor.command.clone(),
            enabled: editor.enabled,
            builtin: editor.builtin,
        }
    }
}

pub(super) fn config_path_in(dir: &Path) -> PathBuf {
    dir.join("external-editors.json")
}

/// Load the external editors list, seeding defaults when missing or corrupt.
/// Probes each entry's availability fresh.
pub fn load(app: &AppHandle) -> Vec<ExternalEditor> {
    match data_dir(app) {
        Ok(dir) => load_in(&dir),
        Err(_) => defaults::defaults()
            .iter()
            .map(ExternalEditor::from)
            .collect(),
    }
}

pub(super) fn load_in(dir: &Path) -> Vec<ExternalEditor> {
    load_entries_in(dir)
        .iter()
        .map(ExternalEditor::from)
        .collect()
}

fn load_entries_in(dir: &Path) -> Vec<EditorEntry> {
    match fs::read_to_string(config_path_in(dir)) {
        Ok(text) => {
            serde_json::from_str::<Vec<EditorEntry>>(&text).unwrap_or_else(|_| defaults::defaults())
        }
        Err(_) => defaults::defaults(),
    }
}

/// Find one configured editor by `editor_id` for launching, without probing
/// unrelated entries.
pub fn find_editor(app: &AppHandle, editor_id: &str) -> Result<ExternalEditor, String> {
    let entries = match data_dir(app) {
        Ok(dir) => load_entries_in(&dir),
        Err(_) => defaults::defaults(),
    };
    find_entry_by_id(&entries, editor_id)
}

pub(super) fn find_entry_by_id(
    entries: &[EditorEntry],
    editor_id: &str,
) -> Result<ExternalEditor, String> {
    let entry = entries
        .iter()
        .find(|entry| entry.id == editor_id)
        .ok_or_else(|| {
            format!(
                "External editor '{editor_id}' is not configured. Check External Editors in Settings."
            )
        })?;
    if !entry.enabled {
        return Err(format!(
            "External editor '{}' is disabled. Enable it in External Editors Settings.",
            entry.name
        ));
    }
    Ok(ExternalEditor {
        id: entry.id.clone(),
        name: entry.name.clone(),
        command: entry.command.clone(),
        enabled: entry.enabled,
        builtin: entry.builtin,
        available: false,
        resolved_path: None,
    })
}

/// Persist the full external editors list atomically (dropping computed fields).
pub fn save(app: &AppHandle, editors: &[ExternalEditor]) -> Result<(), String> {
    save_in(&data_dir(app)?, editors)
}

pub(super) fn save_in(dir: &Path, editors: &[ExternalEditor]) -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    save_in_locked(dir, editors)
}

fn save_in_locked(dir: &Path, editors: &[ExternalEditor]) -> Result<(), String> {
    let entries: Vec<EditorEntry> = editors.iter().map(EditorEntry::from).collect();
    let json = serde_json::to_string_pretty(&entries)
        .map_err(|e| format!("failed to serialize external editors: {e}"))?;
    write_atomically(&config_path_in(dir), &json, "external editors")
}

/// Reset the external editors config to the shipped defaults and return them
/// (with availability probed).
pub fn reset_to_defaults(app: &AppHandle) -> Result<Vec<ExternalEditor>, String> {
    reset_to_defaults_in(&data_dir(app)?)
}

pub(super) fn reset_to_defaults_in(dir: &Path) -> Result<Vec<ExternalEditor>, String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let editors: Vec<ExternalEditor> = defaults::defaults()
        .iter()
        .map(ExternalEditor::from)
        .collect();
    save_in_locked(dir, &editors)?;
    Ok(editors)
}

#[cfg(test)]
mod tests;
