//! The repository Files browser: worktree reads, the in-app editor's guarded write, and open/reveal.

use super::{CommandError, blocking};
use crate::git;
use crate::git::types::{DirectoryEntry, RepoFileContent, RepoFileWriteResult, RepoFiles};

/// Every file in the worktree (tracked + untracked, ignored excluded),
/// repo-relative and sorted, bounded to the listing cap with `truncated` set
/// when the repository has more. The status pass can be expensive on large
/// repos, so run it on the blocking pool like `commit_graph`.
/// The sub-folders of `path`, for browsing a server in the remote open dialog.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn list_directory(path: String) -> Result<Vec<DirectoryEntry>, CommandError> {
    blocking(move || git::directory::list_directory(&path)).await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn list_repo_files(path: String) -> Result<RepoFiles, CommandError> {
    blocking(move || git::status::list_repo_files(&path)).await
}

/// The full file tree of commit `oid` (blob paths only, gitlinks skipped),
/// repo-relative and sorted — the Files tab's commit view, bounded and flagged
/// like `list_repo_files`. The tree walk can be expensive on large commits, so
/// it runs on the blocking pool like its worktree sibling.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn list_commit_files(path: String, oid: String) -> Result<RepoFiles, CommandError> {
    blocking(move || git::status::list_commit_files(&path, &oid)).await
}

/// Read one worktree file's text for the read-only viewer. Binary/oversized
/// content comes back as flags, never raw bytes. Reads up to a couple MiB off
/// disk, so it runs on the blocking pool (like `read_binary_blob`).
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn repo_file_text(
    path: String,
    file: String,
    max_bytes: Option<u64>,
) -> Result<RepoFileContent, CommandError> {
    blocking(move || git::status::repo_file_text(&path, &file, max_bytes)).await
}

/// Read one file's text as of commit `oid` for the read-only viewer — the
/// Files tab's commit view shows the bytes that commit recorded, never the
/// worktree. Reads a blob (possibly inflating a packed object), so it runs on
/// the blocking pool like the worktree read.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn commit_file_text(
    path: String,
    oid: String,
    file: String,
) -> Result<RepoFileContent, CommandError> {
    blocking(move || git::status::commit_file_text(&path, &oid, &file)).await
}

/// The committed (HEAD) text of one file — the baseline for the viewer/editor's
/// uncommitted-change gutter markers. `None` when there's nothing to diff
/// against (unborn HEAD, untracked path, binary/oversized blob). Reads a blob,
/// so it runs on the blocking pool like the worktree read.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn repo_file_head_text(
    path: String,
    file: String,
) -> Result<Option<String>, CommandError> {
    blocking(move || git::status::repo_file_head_text(&path, &file)).await
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn index_file_text(path: String, file: String) -> Result<Option<String>, CommandError> {
    blocking(move || git::status::index_file_text(&path, &file)).await
}

/// Save an edited worktree file back to disk for the in-app file editor. A
/// guarded, atomic write (overwrite-only, binary + exact-state refusals, temp +
/// rename) that runs on the blocking pool like the read; resolves with the next
/// exact-state lease for sequential saves.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn write_repo_file(
    path: String,
    file: String,
    content: String,
    expected_size: u64,
    expected_state: String,
) -> Result<RepoFileWriteResult, CommandError> {
    blocking(move || {
        git::write::files::write_repo_file(&path, &file, &content, expected_size, &expected_state)
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn reveal_in_file_manager(path: String, file: String) -> Result<String, CommandError> {
    blocking(move || git::write::reveal::reveal_in_file_manager(&path, &file)).await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn open_path_default(path: String, file: String) -> Result<String, CommandError> {
    blocking(move || git::write::open_path::open_path_default(&path, &file)).await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn open_path_difftool(path: String, file: String) -> Result<String, CommandError> {
    blocking(move || git::write::open_path::open_path_difftool(&path, &file)).await
}

/// Open a repo-relative worktree leaf in the configured external editor
/// `editor_id`, optionally targeting 1-based `line`.
#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn open_path_in_editor(
    app: tauri::AppHandle,
    path: String,
    file: String,
    editor_id: String,
    line: Option<u32>,
) -> Result<String, CommandError> {
    blocking(move || {
        let editor = crate::external_editors::find_editor(&app, &editor_id)?;
        let fallbacks = crate::external_editors::fallback_paths_for_command(&editor.command);
        launch_in_editor(&path, &file, &editor.command, fallbacks, line)
    })
    .await
}

/// Resolve `file` through the guarded worktree lookup and launch the editor on
/// exactly the paths it returned, directly rather than through a shell.
#[cfg(feature = "desktop")]
fn launch_in_editor(
    repo: &str,
    file: &str,
    command_template: &str,
    fallback_paths: &[&str],
    line: Option<u32>,
) -> Result<String, String> {
    let (absolute, workdir) = git::write::open_path::editor_target(repo, file)?;
    crate::external_editors::launch::launch_editor(
        &workdir,
        &absolute,
        command_template,
        fallback_paths,
        line,
    )?;
    Ok(format!("Opened {}", absolute.display()))
}

#[cfg(all(test, feature = "desktop"))]
mod tests;
