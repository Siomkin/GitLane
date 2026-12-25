//! Branch checkout/create/delete/rename and history-rewriting operations (merge, rebase, reset, cherry-pick, revert).

use super::{CommandError, blocking};
use crate::git;

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn checkout(
    path: String,
    target: String,
    detached: bool,
) -> Result<String, CommandError> {
    let mode = git::write::branch_checkout::CheckoutMode::from_detached(detached);
    blocking(move || git::write::branch_checkout::checkout(&path, &target, mode)).await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn checkout_remote_branch(
    path: String,
    remote: String,
    branch: String,
) -> Result<String, CommandError> {
    blocking(move || git::write::branch_checkout::checkout_remote_branch(&path, &remote, &branch))
        .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn create_branch(
    path: String,
    name: String,
    start_point: String,
    expected_oid: String,
) -> Result<String, CommandError> {
    blocking(move || git::write::branches::create_branch(&path, &name, &start_point, &expected_oid))
        .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn delete_branch(
    path: String,
    name: String,
    expected_oid: String,
    force: bool,
) -> Result<git::types::BranchDeleteOutcome, CommandError> {
    let mode = git::write::branches::BranchDeleteMode::from_force(force);
    blocking(move || git::write::branches::delete_branch(&path, &name, &expected_oid, mode)).await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn rename_branch(path: String, old: String, new: String) -> Result<String, CommandError> {
    blocking(move || git::write::branches::rename_branch(&path, &old, &new)).await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn set_upstream(
    path: String,
    branch: String,
    upstream: String,
) -> Result<String, CommandError> {
    blocking(move || git::write::branches::set_upstream(&path, &branch, &upstream)).await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn merge_branch(
    path: String,
    source: String,
    expected_source_oid: String,
    destination: Option<String>,
    expected_destination_oid: String,
) -> Result<String, CommandError> {
    blocking(move || {
        git::write::history::merge_into(
            &path,
            &source,
            &expected_source_oid,
            destination.as_deref(),
            &expected_destination_oid,
        )
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn fast_forward_branch(
    path: String,
    branch: String,
    expected_branch_oid: String,
    target_oid: String,
) -> Result<String, CommandError> {
    blocking(move || {
        git::write::history::fast_forward_branch_at(
            &path,
            &branch,
            &expected_branch_oid,
            &target_oid,
        )
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn rebase_onto(
    path: String,
    source: String,
    expected_source_oid: String,
    onto_oid: String,
    expected_worktree_path: Option<String>,
) -> Result<String, CommandError> {
    blocking(move || {
        git::write::history::rebase(
            &path,
            &source,
            &expected_source_oid,
            &onto_oid,
            expected_worktree_path.as_deref(),
        )
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn reset_to(
    path: String,
    request: git::types::ResetToRequest,
) -> Result<String, CommandError> {
    blocking(move || git::write::reset::reset_to(&path, &request)).await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn cherry_pick_many(
    path: String,
    expected_branch: Option<String>,
    expected_oid: String,
    commits: Vec<String>,
) -> Result<String, CommandError> {
    blocking(move || {
        git::write::history::cherry_pick_many_onto(
            &path,
            expected_branch.as_deref(),
            &expected_oid,
            &commits,
        )
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn revert_many(
    path: String,
    expected_branch: Option<String>,
    expected_oid: String,
    commits: Vec<String>,
) -> Result<String, CommandError> {
    blocking(move || {
        git::write::history::revert_many_onto(
            &path,
            expected_branch.as_deref(),
            &expected_oid,
            &commits,
        )
    })
    .await
}

/// Dry-run a merge of `theirs` into `ours`; the repository is not changed.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn preview_merge_conflicts(
    path: String,
    ours: String,
    theirs: String,
) -> Result<git::types::MergeConflictPreview, CommandError> {
    blocking(move || git::write::merge_preview::preview_merge_conflicts(&path, &ours, &theirs))
        .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn list_merge_history(
    path: String,
    limit: Option<usize>,
) -> Result<git::types::MergeHistory, CommandError> {
    let limit = limit
        .unwrap_or(git::read::DEFAULT_MERGE_HISTORY_LIMIT)
        .clamp(1, git::read::MAX_MERGE_HISTORY_LIMIT);
    blocking(move || git::read::list_merge_history(&path, limit)).await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn step_merge_history(
    path: String,
    request: git::types::MergeHistoryStepRequest,
) -> Result<git::types::MergeHistoryStepOutcome, CommandError> {
    blocking(move || git::write::history::step_merge_history(&path, &request)).await
}
