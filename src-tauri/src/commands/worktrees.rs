//! Linked-worktree management and the branch↔worktree hand-off flows.

use super::{CommandError, blocking};
use crate::git;
use crate::git::types::WorktreeInfo;

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn list_worktrees(path: String) -> Result<Vec<WorktreeInfo>, CommandError> {
    blocking(move || git::write::worktrees::worktrees(&path)).await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn add_worktree(
    path: String,
    worktree_path: String,
    reference: String,
    new_branch: Option<String>,
) -> Result<String, CommandError> {
    blocking(move || {
        git::write::worktrees::add_worktree(
            &path,
            &worktree_path,
            &reference,
            new_branch.as_deref(),
        )
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn create_branch_in_worktree(
    path: String,
    worktree_path: String,
    name: String,
    expected_oid: String,
) -> Result<String, CommandError> {
    blocking(move || {
        git::write::worktrees::create_branch_in_worktree(
            &path,
            &worktree_path,
            &name,
            &expected_oid,
        )
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn rebase_worktree(
    path: String,
    worktree_path: String,
    expected_head_oid: String,
    onto_oid: String,
) -> Result<String, CommandError> {
    blocking(move || {
        git::write::worktrees::rebase_worktree(&path, &worktree_path, &expected_head_oid, &onto_oid)
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn fast_forward_worktree(
    path: String,
    worktree_path: String,
    expected_head_oid: String,
    target_oid: String,
) -> Result<String, CommandError> {
    blocking(move || {
        git::write::worktrees::fast_forward_worktree(
            &path,
            &worktree_path,
            &expected_head_oid,
            &target_oid,
        )
    })
    .await
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn move_branch_to_worktree(
    app: tauri::AppHandle,
    path: String,
    branch: String,
    from_worktree_path: String,
    to_worktree_path: String,
    carry: bool,
) -> Result<String, CommandError> {
    let carry = git::write::worktrees::CarryChanges::from_carry(carry);
    blocking(move || {
        git::write::worktrees::move_branch_to_worktree(
            &path,
            &branch,
            &from_worktree_path,
            &to_worktree_path,
            carry,
            // Forward each phase to the webview so the hand-off dialog can tick
            // its checklist live; a lost event only degrades the progress UI.
            &|step| {
                crate::events::emit(
                    &app,
                    crate::events::HANDOFF_PROGRESS,
                    crate::events::HandoffProgressEvent {
                        step: step.to_string(),
                    },
                );
            },
        )
    })
    .await
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn delete_branch_with_worktree(
    app: tauri::AppHandle,
    path: String,
    branch: String,
    from_worktree_path: String,
    expected_oid: String,
    expected_state: String,
) -> Result<git::types::BranchDeleteOutcome, CommandError> {
    blocking(move || {
        git::write::worktrees::delete_branch_with_worktree(
            &path,
            &branch,
            &from_worktree_path,
            &expected_oid,
            &expected_state,
            // Forward each phase to the webview so the delete dialog can tick its
            // checklist live; a lost event only degrades the progress UI.
            &|step| {
                crate::events::emit(
                    &app,
                    crate::events::DELETE_WORKTREE_PROGRESS,
                    crate::events::DeleteWorktreeProgressEvent {
                        step: step.to_string(),
                    },
                );
            },
        )
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn preview_remove_worktree(
    path: String,
    worktree_path: String,
) -> Result<git::types::RemoveWorktreePreview, CommandError> {
    blocking(move || {
        git::write::worktrees::removal_lease::preview_remove_worktree(&path, &worktree_path)
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn remove_worktree(
    path: String,
    worktree_path: String,
    expected_state: String,
) -> Result<String, CommandError> {
    blocking(move || git::write::worktrees::remove_worktree(&path, &worktree_path, &expected_state))
        .await
}

/// Uncommitted work in a linked worktree, probed on demand so a removal confirm
/// can quote what a forced remove would discard (GL-296). Kept out of the
/// worktree list because that refreshes on every filesystem event.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn worktree_dirty_state(
    worktree_path: String,
) -> Result<git::types::WorktreeDirtyState, CommandError> {
    blocking(move || git::write::worktrees::worktree_dirty_state(&worktree_path)).await
}

/// Whether a linked worktree currently holds uncommitted work — one bit for the
/// graph's dirty dot, so a branch checked out in another worktree reads as
/// having unsaved work without opening it. A cheaper probe than
/// `worktree_dirty_state` (no ignored pass, untracked directories collapsed);
/// like it, it costs a `git status` and so never rides the worktree-list refresh.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn worktree_is_dirty(worktree_path: String) -> Result<bool, CommandError> {
    blocking(move || git::write::worktrees::worktree_is_dirty(&worktree_path)).await
}
