//! Guarded clean adjacent Back/Forward steps through local merge history.
//!
//! When the working tree is clean (no uncommitted tracked changes and no
//! untracked files obstructing the target commit), Back/Forward executes in one
//! click using the same `hard_reset_lease` scope validation and
//! `--no-replace-objects` hard reset as `write/reset.rs`. Any dirtiness or
//! obstruction returns [`MergeHistoryStepOutcome::NeedsConfirmation`] without
//! mutating so the frontend can open the standard reset confirmation preview.

use super::super::error::WriteError;
use super::super::hard_reset_lease;
use super::super::head::{ensure_commit_exists, ensure_expected_branch_tip, ensure_expected_head};
use super::super::operands::ensure_exact_oid;
use crate::git::types::{
    MergeHistoryStepOutcome, MergeHistoryStepRequest, MergeStepConfirmReason, MergeStepDirection,
};

fn direction_label(direction: MergeStepDirection) -> &'static str {
    match direction {
        MergeStepDirection::Back => "back",
        MergeStepDirection::Forward => "forward",
    }
}

/// Execute a clean adjacent Back or Forward step on the checked-out branch.
pub fn step_merge_history(
    repo: &str,
    request: &MergeHistoryStepRequest,
) -> Result<MergeHistoryStepOutcome, WriteError> {
    let _index_guard = super::super::index_lock::lock_index_writes(repo)?;
    let _dir = direction_label(request.direction);
    ensure_exact_oid(&request.expected_head_oid)?;
    ensure_exact_oid(&request.target_oid)?;

    // Tip/HEAD CAS first without switching branches.
    ensure_expected_branch_tip(repo, &request.expected_branch, &request.expected_head_oid)?;
    hard_reset_lease::ensure_source_is_checked_out(repo, &request.expected_branch)
        .map_err(|reason| WriteError::stale(&format!("Cannot step {_dir}: {reason}")))?;
    ensure_expected_head(
        repo,
        Some(&request.expected_branch),
        Some(&request.expected_head_oid),
    )?;
    ensure_commit_exists(repo, &request.target_oid)?;

    // Fail closed to confirmation if anything in the worktree would be affected.
    if !hard_reset_lease::preview_tracked_changes(repo, 1)?.is_empty() {
        return Ok(MergeHistoryStepOutcome::NeedsConfirmation {
            reason: MergeStepConfirmReason::DirtyWorktree,
        });
    }
    if !hard_reset_lease::preview_untracked_obstructions(repo, &request.target_oid)?.is_empty() {
        return Ok(MergeHistoryStepOutcome::NeedsConfirmation {
            reason: MergeStepConfirmReason::UntrackedObstructions,
        });
    }

    let (expected_state, expected_head_branch, expected_head_oid) =
        hard_reset_lease::capture(repo, &request.target_oid)?;
    let validated = hard_reset_lease::validate_at_mutation_boundary(
        repo,
        &request.target_oid,
        &expected_state,
        expected_head_branch.as_deref(),
        expected_head_oid.as_deref(),
    )?;
    let output = validated.run(&[
        "--no-replace-objects",
        "reset",
        "--hard",
        &request.target_oid,
    ])?;
    Ok(MergeHistoryStepOutcome::Applied { output })
}
