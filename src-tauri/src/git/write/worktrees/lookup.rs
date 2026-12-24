//! Finding a registered worktree and checking it is still the one the user saw.
//!
//! The frontend captures a worktree's path (and HEAD) when its menu opens.
//! These re-read live state and fail closed, so a command never acts on a
//! worktree that moved in between. Each helper stops where all its callers
//! agree; a caller runs its own further checks in its own order.

use super::super::error::WriteError;
use super::list::worktrees;
use super::paths::same_path;
use crate::git::types::WorktreeInfo;

/// The worktree registered at `worktree_path`.
pub(in crate::git::write) fn registered_worktree(
    repo: &str,
    worktree_path: &str,
) -> Result<WorktreeInfo, WriteError> {
    worktrees(repo)?
        .into_iter()
        .find(|worktree| same_path(&worktree.path, worktree_path))
        .ok_or_else(|| {
            WriteError::stale(&format!(
                "No worktree is registered at {worktree_path} anymore."
            ))
        })
}

/// [`registered_worktree`], refusing one with no working tree to act in.
pub(in crate::git::write) fn usable_worktree(
    repo: &str,
    worktree_path: &str,
) -> Result<WorktreeInfo, WriteError> {
    let worktree = registered_worktree(repo, worktree_path)?;
    if worktree.bare {
        return Err(WriteError::Git(
            "A bare repository has no working tree.".into(),
        ));
    }
    if worktree.prunable {
        return Err(WriteError::stale("The worktree's directory is missing."));
    }
    Ok(worktree)
}

/// [`usable_worktree`], refusing one that is not detached at `expected_oid`.
pub(super) fn detached_worktree_at(
    repo: &str,
    worktree_path: &str,
    expected_oid: &str,
) -> Result<WorktreeInfo, WriteError> {
    let worktree = usable_worktree(repo, worktree_path)?;
    if let Some(branch) = &worktree.branch {
        return Err(WriteError::stale(&format!(
            "The worktree is no longer detached; it has {branch} checked out."
        )));
    }
    if worktree.head.as_deref() != Some(expected_oid) {
        return Err(WriteError::stale("The worktree's HEAD changed."));
    }
    Ok(worktree)
}
