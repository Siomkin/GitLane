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
/// When `source` is checked out in another registered non-bare, non-prunable
/// worktree, run `git rebase <onto_oid>` inside that owning worktree instead
/// so the currently open worktree is left untouched.
pub fn rebase(
    repo: &str,
    source: &str,
    expected_source_oid: &str,
    onto_oid: &str,
) -> Result<String, String> {
    let _index_guard = super::super::index_lock::lock_index_writes(repo)?;
    ensure_operand(source)?;
    let _identity_guard = super::super::identity::lock_identity_config(repo)?;
    let identity_args = super::super::identity::pinned_card_args(
        repo,
        super::super::identity::SigningOperation::Commit,
    )?;
    ensure_commit_exists(repo, onto_oid)?;
    if source == "HEAD" {
        ensure_expected_head(repo, None, Some(expected_source_oid))?;
        return run_commit_git_locked(repo, &identity_args, &["rebase", onto_oid, source]);
    }
    ensure_expected_branch_tip(repo, source, expected_source_oid)?;
    if current_branch(repo).as_deref() != Some(source) {
        let listed = super::super::worktrees::worktrees(repo)?;
        if let Some(owner) = listed.iter().find(|worktree| {
            worktree.branch.as_deref() == Some(source) && !worktree.bare && !worktree.prunable
        }) {
            super::super::worktrees::ensure_no_active_operation(&owner.path, "rebase")?;
            ensure_expected_head(&owner.path, Some(source), Some(expected_source_oid))?;
            return run_commit_git_locked(&owner.path, &identity_args, &["rebase", onto_oid]);
        }
        if let Some(claim) = super::super::worktrees::branch_claim(repo, source, &listed)? {
            return Err(format!(
                "Cannot rebase {source}: it is {}.",
                claim.describe()
            ));
        }
    }
    run_commit_git_locked(repo, &identity_args, &["rebase", onto_oid, source])
}
