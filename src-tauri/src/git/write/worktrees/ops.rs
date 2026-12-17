//! Rebase and fast-forward operations targeting a detached registered worktree.

use super::super::cli::run_git;
use super::super::head::{ensure_commit_exists, ensure_expected_head};
use super::super::operands::{ensure_exact_oid, ensure_operand};
use super::claims::ensure_no_active_operation;
use super::list::worktrees;
use super::paths::same_path;
use crate::git::types::WorktreeInfo;

fn validate_detached_worktree(
    repo: &str,
    worktree_path: &str,
    expected_head_oid: &str,
    action: &str,
) -> Result<WorktreeInfo, String> {
    let worktree = worktrees(repo)?
        .into_iter()
        .find(|wt| same_path(&wt.path, worktree_path))
        .ok_or_else(|| {
            format!("No worktree is registered at {worktree_path} anymore. Refresh and try again.")
        })?;
    if worktree.bare {
        return Err("A bare repository has no working tree.".into());
    }
    if worktree.prunable {
        return Err("The worktree's directory is missing. Refresh and try again.".into());
    }
    if let Some(branch) = &worktree.branch {
        return Err(format!(
            "The worktree is no longer detached; it has {branch} checked out. Refresh and try again."
        ));
    }
    if worktree.head.as_deref() != Some(expected_head_oid) {
        return Err("The worktree's HEAD changed. Refresh and try again.".into());
    }
    ensure_no_active_operation(&worktree.path, action)?;
    ensure_expected_head(&worktree.path, None, Some(expected_head_oid))?;
    Ok(worktree)
}

/// Rebase a detached registered worktree onto `onto_oid` in place under the
/// repository's shared `commondir` index lock and pinned commit identity.
pub fn rebase_worktree(
    repo: &str,
    worktree_path: &str,
    expected_head_oid: &str,
    onto_oid: &str,
) -> Result<String, String> {
    ensure_operand(worktree_path)?;
    ensure_exact_oid(expected_head_oid)?;
    ensure_exact_oid(onto_oid)?;
    let _index_guard = super::super::index_lock::lock_index_writes(repo)?;
    let _identity_guard = super::super::identity::lock_identity_config(repo)?;
    let identity_args = super::super::identity::pinned_card_args(
        repo,
        super::super::identity::SigningOperation::Commit,
    )?;
    ensure_commit_exists(repo, onto_oid)?;
    let worktree = validate_detached_worktree(repo, worktree_path, expected_head_oid, "rebase")?;
    super::super::history::run_commit_git_locked(
        &worktree.path,
        &identity_args,
        &["rebase", "--no-autostash", onto_oid],
    )
}

/// Fast-forward a detached registered worktree to `target_oid` in place under
/// the repository's shared `commondir` index lock.
pub fn fast_forward_worktree(
    repo: &str,
    worktree_path: &str,
    expected_head_oid: &str,
    target_oid: &str,
) -> Result<String, String> {
    ensure_operand(worktree_path)?;
    ensure_exact_oid(expected_head_oid)?;
    ensure_exact_oid(target_oid)?;
    let _index_guard = super::super::index_lock::lock_index_writes(repo)?;
    ensure_commit_exists(repo, target_oid)?;
    let worktree =
        validate_detached_worktree(repo, worktree_path, expected_head_oid, "fast-forward")?;
    run_git(
        &worktree.path,
        &["merge", "--ff-only", "--no-autostash", target_oid],
    )
}
