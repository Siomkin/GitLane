//! Stage, unstage or discard one hunk, or stage or unstage one line, from a
//! displayed diff.

use super::super::cli::{run_git_stdout_raw, run_git_with_bytes};
use super::extract::{extract_single_hunk_patch, extract_single_line_patch};
use super::runners::{apply_hunk_patch, done_verb, patch_diff_args};
use crate::git::status::IndexSide;
use crate::git::types::ApplyLineRequest;
use crate::git::write::error::WriteError;

/// Stage one hunk from the worktree diff (`side` is [`IndexSide::Unstaged`]),
/// or unstage one hunk from the staged diff ([`IndexSide::Staged`]). Git still
/// owns patch parsing/application; the frontend only chooses a hunk index from
/// the diff it is showing.
pub fn apply_hunk(
    repo: &str,
    file: &str,
    side: IndexSide,
    hunk_index: usize,
    expected_header: &str,
    expected_body: &str,
) -> Result<String, WriteError> {
    let _index_guard = super::super::index_lock::lock_index_writes(repo)?;
    let args = patch_diff_args(side, file);
    let diff = run_git_stdout_raw(repo, &args)?;
    let patch = extract_single_hunk_patch(&diff, hunk_index, expected_header, expected_body)?;
    apply_hunk_patch(repo, &patch, side)?;
    Ok(format!("{} hunk in {file}", done_verb(side)))
}

/// Restore one hunk of the worktree diff to its index content in the working
/// tree. The index is never touched, so a hunk on top of staged lines goes back
/// to the staged version.
pub fn discard_hunk(
    repo: &str,
    file: &str,
    hunk_index: usize,
    expected_header: &str,
    expected_body: &str,
) -> Result<String, WriteError> {
    let _index_guard = super::super::index_lock::lock_index_writes(repo)?;
    let diff = run_git_stdout_raw(repo, &patch_diff_args(IndexSide::Unstaged, file))?;
    let patch = extract_single_hunk_patch(&diff, hunk_index, expected_header, expected_body)?;
    // Reversing a new-file patch (intent-to-add) would delete the file.
    if patch
        .split(|byte| *byte == b'\n')
        .take_while(|line| !line.starts_with(b"@@ "))
        .any(|line| line.starts_with(b"new file mode "))
    {
        return Err(WriteError::Git(
            "A new file can only be discarded as a whole".to_string(),
        ));
    }
    run_git_with_bytes(
        repo,
        &["apply", "--reverse", "--whitespace=nowarn", "-"],
        &patch,
    )?;
    Ok(format!("Discarded hunk in {file}"))
}

/// Stage one changed line from the worktree diff, or unstage one changed line
/// from the staged diff when `request.staged` is true. The frontend identifies
/// the displayed line; Rust regenerates the current patch and rejects stale
/// line state before applying anything.
pub fn apply_line(repo: &str, request: &ApplyLineRequest) -> Result<String, WriteError> {
    let side = IndexSide::from_staged(request.staged);
    let _index_guard = super::super::index_lock::lock_index_writes(repo)?;
    let args = patch_diff_args(side, &request.file);
    let diff = run_git_stdout_raw(repo, &args)?;
    let patch = extract_single_line_patch(
        &diff,
        request.hunk_index,
        request.line_index,
        &request.expected_kind,
        &request.expected_content,
        request.expected_old_no,
        request.expected_new_no,
        side == IndexSide::Staged,
    )?;
    apply_hunk_patch(repo, &patch, side)?;
    Ok(format!("{} line in {}", done_verb(side), request.file))
}
