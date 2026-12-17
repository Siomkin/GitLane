//! Rebasing a source branch onto a captured target commit.

use super::super::head::{
    current_branch, ensure_commit_exists, ensure_expected_branch_tip, ensure_expected_head,
};
use super::super::operands::ensure_operand;
use super::commit_runner::run_commit_git_locked;

/// Rebase `source` onto `onto`.
///
/// Passing both operands to one `git rebase <onto> <source>` process is
/// deliberate: the source branch is part of the write contract instead of
/// depending on whichever branch happens to be checked out when the command
/// starts. Git performs the source checkout itself before replaying commits.
///
/// When `expected_worktree_path` is `Some`, `source` must still be checked out
/// in that registered non-bare, non-prunable worktree under the write lock; if
/// ownership changed (branch switched or worktree removed), reject as a stale
/// lease instead of falling through to the active worktree.
pub fn rebase(
    repo: &str,
    source: &str,
    expected_source_oid: &str,
    onto_oid: &str,
    expected_worktree_path: Option<&str>,
) -> Result<String, String> {
    let _index_guard = super::super::index_lock::lock_index_writes(repo)?;
    ensure_operand(source)?;
    if let Some(expected_wt) = expected_worktree_path {
        ensure_operand(expected_wt)?;
    }
    let _identity_guard = super::super::identity::lock_identity_config(repo)?;
    let identity_args = super::super::identity::pinned_card_args(
        repo,
        super::super::identity::SigningOperation::Commit,
    )?;
    ensure_commit_exists(repo, onto_oid)?;
    if source == "HEAD" {
        if expected_worktree_path.is_some() {
            return Err(
                "Cannot specify an owning worktree when rebasing HEAD. Refresh and try again."
                    .into(),
            );
        }
        ensure_expected_head(repo, None, Some(expected_source_oid))?;
        return run_commit_git_locked(repo, &identity_args, &["rebase", onto_oid, source]);
    }
    ensure_expected_branch_tip(repo, source, expected_source_oid)?;
    if let Some(expected_wt) = expected_worktree_path {
        let listed = super::super::worktrees::worktrees(repo)?;
        let owner = listed
            .iter()
            .find(|wt| super::super::worktrees::same_path(&wt.path, expected_wt))
            .ok_or_else(|| {
                format!(
                    "No worktree is registered at {expected_wt} anymore. Refresh and try again."
                )
            })?;
        if owner.bare {
            return Err("A bare repository has no working tree.".into());
        }
        if owner.prunable {
            return Err("The worktree's directory is missing. Refresh and try again.".into());
        }
        super::super::worktrees::ensure_no_active_operation(&owner.path, "rebase")?;
        if owner.branch.as_deref() != Some(source) {
            return Err(format!(
                "{source} is no longer checked out at {expected_wt}. Refresh and try again."
            ));
        }
        ensure_expected_head(&owner.path, Some(source), Some(expected_source_oid))?;
        return run_commit_git_locked(
            &owner.path,
            &identity_args,
            &["rebase", "--no-autostash", onto_oid],
        );
    }
    if current_branch(repo).as_deref() != Some(source) {
        let listed = super::super::worktrees::worktrees(repo)?;
        if let Some(claim) = super::super::worktrees::branch_claim(repo, source, &listed)? {
            return Err(format!(
                "Cannot rebase {source}: it is {}. Refresh and try again.",
                claim.describe()
            ));
        }
    }
    run_commit_git_locked(repo, &identity_args, &["rebase", onto_oid, source])
}
