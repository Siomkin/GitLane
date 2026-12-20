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

#[cfg(test)]
std::thread_local! {
    static MERGE_STEP_BEFORE_CAPTURE_TEST_HOOK: std::cell::RefCell<Option<Box<dyn FnOnce()>>> =
        std::cell::RefCell::new(None);
}

#[cfg(test)]
pub(crate) fn set_merge_step_before_capture_test_hook(hook: impl FnOnce() + 'static) {
    MERGE_STEP_BEFORE_CAPTURE_TEST_HOOK.with(|slot| {
        assert!(slot.borrow_mut().replace(Box::new(hook)).is_none());
    });
}

#[cfg(test)]
fn run_before_capture_test_hook() {
    MERGE_STEP_BEFORE_CAPTURE_TEST_HOOK.with(|slot| {
        if let Some(hook) = slot.borrow_mut().take() {
            hook();
        }
    });
}

#[cfg(not(test))]
fn run_before_capture_test_hook() {}

/// Execute a clean adjacent Back or Forward step on the checked-out branch.
pub fn step_merge_history(
    repo: &str,
    request: &MergeHistoryStepRequest,
) -> Result<MergeHistoryStepOutcome, WriteError> {
    let _index_guard = super::super::index_lock::lock_index_writes(repo)?;
    let dir = direction_label(request.direction);
    ensure_exact_oid(&request.expected_head_oid)?;
    ensure_exact_oid(&request.target_oid)?;

    // Tip/HEAD CAS first without switching branches.
    ensure_expected_branch_tip(repo, &request.expected_branch, &request.expected_head_oid)?;
    hard_reset_lease::ensure_source_is_checked_out(repo, &request.expected_branch)
        .map_err(|reason| WriteError::stale(&format!("Cannot step {dir}: {reason}")))?;
    ensure_expected_head(
        repo,
        Some(&request.expected_branch),
        Some(&request.expected_head_oid),
    )?;
    ensure_commit_exists(repo, &request.target_oid)?;

    if let Some(expected_state) = request.confirmed_state.as_deref() {
        if expected_state.is_empty() {
            return Err(WriteError::stale(
                "Confirmed merge step requires the exact-state lease from its preview.",
            ));
        }
        hard_reset_lease::run_before_mutation_test_hook();
        let validated = hard_reset_lease::validate_confirmed_merge_step_at_mutation_boundary(
            repo,
            &request.target_oid,
            expected_state,
            &request.expected_branch,
            &request.expected_head_oid,
        )?;
        let output = validated.run(&[
            "--no-replace-objects",
            "reset",
            "--hard",
            &request.target_oid,
        ])?;
        return Ok(MergeHistoryStepOutcome::Applied { output });
    }

    run_before_capture_test_hook();

    // Derive cleanliness and baseline from the same lease snapshot validated
    // against the caller's original branch and HEAD OID.
    let lease = hard_reset_lease::capture_for_expected_head(
        repo,
        &request.target_oid,
        &request.expected_branch,
        &request.expected_head_oid,
    )?;
    if lease.has_tracked_changes {
        return Ok(MergeHistoryStepOutcome::NeedsConfirmation {
            reason: MergeStepConfirmReason::DirtyWorktree,
        });
    }
    if lease.has_obstructions {
        return Ok(MergeHistoryStepOutcome::NeedsConfirmation {
            reason: MergeStepConfirmReason::UntrackedObstructions,
        });
    }

    hard_reset_lease::run_before_mutation_test_hook();

    let validated = hard_reset_lease::validate_clean_at_mutation_boundary(
        repo,
        &request.target_oid,
        &lease.expected_state,
        &request.expected_branch,
        &request.expected_head_oid,
    )?;
    let output = validated.run(&[
        "--no-replace-objects",
        "reset",
        "--hard",
        &request.target_oid,
    ])?;
    Ok(MergeHistoryStepOutcome::Applied { output })
}
