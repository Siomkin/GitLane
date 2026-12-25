//! Active merge/rebase/cherry-pick/revert state reads.

use git2::{Repository, RepositoryState};

use crate::git::handoff;
use crate::git::read::open;
use crate::git::types::{OperationAdvisory, OperationKind, OperationStatus};

use super::files::conflict_files;

/// Map libgit2's `RepositoryState` to the operation key the frontend expects.
/// Anything that isn't a merge/rebase/cherry-pick/revert (Clean, Bisect,
/// ApplyMailbox, …) reports [`OperationKind::None`] — the conflict workflow
/// only covers the operations GitLane can drive to completion.
/// Non-drivable-but-active states (`git am`, bisect) are surfaced separately
/// via [`advisory_kind`].
fn operation_kind(state: RepositoryState) -> OperationKind {
    match state {
        RepositoryState::Merge => OperationKind::Merge,
        RepositoryState::Revert | RepositoryState::RevertSequence => OperationKind::Revert,
        RepositoryState::CherryPick | RepositoryState::CherryPickSequence => {
            OperationKind::CherryPick
        }
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => OperationKind::Rebase,
        _ => OperationKind::None,
    }
}

/// Map the non-drivable-but-active states to a read-only advisory. GitLane
/// can't drive `git am` or bisect to completion, but it must not pretend the
/// repo is clean either — the frontend shows a read-only banner pointing the
/// user at the terminal. `ApplyMailboxOrRebase` is git's ambiguous "am or
/// rebase" state; treat it as apply-mailbox since the drivable rebase states
/// above are matched first.
fn advisory_kind(state: RepositoryState) -> OperationAdvisory {
    match state {
        RepositoryState::ApplyMailbox | RepositoryState::ApplyMailboxOrRebase => {
            OperationAdvisory::ApplyMailbox
        }
        RepositoryState::Bisect => OperationAdvisory::Bisect,
        _ => OperationAdvisory::None,
    }
}

/// The active operation (if any) plus its outstanding conflicts.
pub fn operation_status(path: &str) -> Result<OperationStatus, git2::Error> {
    let mut repo = open(path)?;
    let state = repo.state();
    let mut kind = operation_kind(state);
    // Read-only advisory (git am / bisect); independent of the drivable `kind`.
    let advisory = advisory_kind(state);
    // A worktree-handoff carry (GL-74) leaves unmerged index entries but no
    // sequencer state (`RepositoryState::Clean`), so libgit2 reports "none".
    // Recognise it from the handoff marker — but gate on the marker's recovery
    // stashes still being on the stack, NOT on `has_conflicts()`. Two reasons:
    //   * Staging the last carry conflict clears the index conflicts; keying off
    //     `has_conflicts()` would drop the operation right then and remove "Finish
    //     carry" before it can drop those stashes / clear the marker (GL-74 P1).
    //   * A stale marker (carry finished/aborted outside the app) whose stashes
    //     are gone must NOT hijack a later unrelated conflict — so we self-heal it.
    if kind == OperationKind::None {
        let marker = handoff::read_marker(repo.path());
        if !marker.is_empty() {
            if carry_stashes_live(&mut repo, &marker) {
                kind = OperationKind::Carry;
            } else {
                handoff::clear_marker(repo.path());
            }
        }
    }
    // Non-sequencer commands (`git stash apply`/`pop`, `git apply -3`,
    // `git checkout -m`) leave unmerged index entries while `repo.state()`
    // stays `Clean`. Surface those as `OperationKind::Unmerged` so the
    // conflict workspace opens — except while a read-only advisory (`git am`,
    // bisect) owns the repo.
    let conflicts = if kind != OperationKind::None {
        conflict_files(&repo)?
    } else if advisory == OperationAdvisory::None {
        let unmerged = conflict_files(&repo)?;
        if !unmerged.is_empty() {
            kind = OperationKind::Unmerged;
        }
        unmerged
    } else {
        Vec::new()
    };
    Ok(OperationStatus {
        kind,
        can_skip: matches!(
            kind,
            OperationKind::Rebase | OperationKind::CherryPick | OperationKind::Revert
        ),
        advisory,
        conflicts,
    })
}

/// Read-only check for any active repository operation (merge, rebase,
/// cherry-pick, revert, bisect, `git am`, live handoff carry, or unmerged index
/// entries). Unlike [`operation_status`], this never mutates stale handoff
/// markers so it is safe to run inside lease validation.
pub(crate) fn has_active_operation(repo: &mut Repository) -> Result<bool, git2::Error> {
    if repo.state() != RepositoryState::Clean {
        return Ok(true);
    }
    let marker = handoff::read_marker(repo.path());
    if !marker.is_empty() && carry_stashes_live(repo, &marker) {
        return Ok(true);
    }
    Ok(!conflict_files(repo)?.is_empty())
}

/// True when at least one stash oid recorded in the handoff `marker` is still on
/// the stack — i.e. the carry's recovery stashes exist and the marker is live.
/// A marker whose stashes are all gone is stale (finished/aborted/dropped outside
/// the app) and must not be treated as an active carry.
fn carry_stashes_live(repo: &mut Repository, wanted: &[String]) -> bool {
    if wanted.is_empty() {
        return false;
    }
    let mut present = false;
    // `stash_foreach` walks `refs/stash`; the oid is the stash commit — exactly
    // what the marker recorded (`rev-parse refs/stash`). Stop at the first match.
    let _ = repo.stash_foreach(|_index, _message, oid| {
        if wanted.iter().any(|w| w == &oid.to_string()) {
            present = true;
            false
        } else {
            true
        }
    });
    present
}
