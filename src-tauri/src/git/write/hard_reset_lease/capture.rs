//! Taking the snapshot the confirm holds, and re-taking it at the mutation
//! boundary so nothing that moved in between goes unnoticed.

use super::fingerprint::{
    ParsedStatus, capture_index_digest, effective_tree_oid_no_replace, fingerprint_with_budget,
    read_status,
};
use super::hooks::{run_after_fingerprint_test_hook, run_capture_test_hook};
use super::obstructions::{case_insensitive_paths, target_obstruction_paths};
use super::scope::{
    UNVERIFIABLE_MESSAGE, ValidatedScope, discover_scope, effective_head_tree_oid,
    ensure_no_replace_refs, fingerprint_into, git_path, head_state, stale_lease,
};
use crate::git::write::error::WriteError;
use crate::num::u64_from_usize;
use std::collections::BTreeMap;
use std::path::Path;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Digest, Sha256};

use crate::git::worktree_fs::{WorktreeLeafObservation, validate_worktree_leaf_observation_path};

use super::super::state_lease::{
    MAX_FINGERPRINT_BYTES, RepositoryScope, hash_field, hash_head, hash_scope, path_label,
};

#[derive(Clone, Copy, PartialEq, Eq)]
enum LeaseMode {
    /// Confirmed hard reset: hashes all status records and fingerprints all
    /// dirty + untracked + obstructing paths (exact `gitlane-hard-reset-v2`
    /// contract).
    Full,
    /// Confirmed merge-history reset: hashes the exact `gitlane-hard-reset-v2`
    /// layout from `preview_reset`, while also rejecting active repository
    /// operations at the mutation boundary.
    ConfirmedMergeStep,
    /// Unconfirmed clean merge step: rejects active operations and skips
    /// non-obstructing untracked files so large unrelated files never consume
    /// the fingerprint budget.
    CleanStep,
}

struct HardResetSnapshot {
    expected_state: String,
    expected_head_branch: Option<String>,
    expected_head_oid: Option<String>,
    target_oid: String,
    has_active_operation: bool,
    has_tracked_changes: bool,
    has_obstructions: bool,
    /// The scope this snapshot was taken in, kept so the mutation can be routed
    /// through the very scope that was validated — see [`ValidatedScope`].
    scope: RepositoryScope,
    /// Cheap per-leaf metadata, by raw git path. Not hashed into the token —
    /// consumed by [`validate_observations`] to close the intra-capture window.
    observations: BTreeMap<Vec<u8>, WorktreeLeafObservation>,
}

/// Recheck every fingerprinted leaf's cheap metadata after the content pass.
///
/// Mirrors `discard_all`'s check of the same name, and runs at the same two
/// points: the end of the stable preview capture, and the mutation boundary. It
/// rereads no content, so almost no delay remains between it and the destructive
/// subprocess — that is the whole point (GL-302 review).
fn validate_observations(snapshot: &HardResetSnapshot) -> Result<(), WriteError> {
    for (raw_path, observation) in &snapshot.observations {
        let path = git_path(raw_path)?;
        if !validate_worktree_leaf_observation_path(
            &snapshot.scope.workdir,
            Path::new(&path),
            observation,
        )
        .map_err(|error| {
            format!(
                "Could not recheck {} before hard reset: {error}",
                path_label(&path)
            )
        })? {
            return Err(stale_lease());
        }
    }
    Ok(())
}

fn capture_once(
    repo: &str,
    target_oid: &str,
    mode: LeaseMode,
) -> Result<HardResetSnapshot, String> {
    let (mut repository, scope) = discover_scope(repo)?;
    ensure_no_replace_refs(&scope)?;
    let (expected_head_branch, expected_head_oid) = head_state(&repository)?;
    let expected_head_tree_oid = effective_head_tree_oid(&scope, expected_head_oid.as_deref())?;
    let target_tree_oid = effective_tree_oid_no_replace(&scope, target_oid)?;
    let index_digest = capture_index_digest(&repository)?;
    let has_active_operation = match mode {
        LeaseMode::Full => false,
        LeaseMode::ConfirmedMergeStep | LeaseMode::CleanStep => {
            crate::git::conflicts::has_active_operation(&mut repository)
                .map_err(|error| format!("Could not inspect repository operation state: {error}"))?
        }
    };
    let ParsedStatus {
        semantic_records,
        tracked_records,
        tracked_dirty_paths,
        untracked_paths,
    } = read_status(&scope)?;
    let case_insensitive = case_insensitive_paths(&repository);
    let obstruction_paths = target_obstruction_paths(&scope, target_oid, case_insensitive)?;
    let has_tracked_changes = !tracked_dirty_paths.is_empty();
    let has_obstructions = !obstruction_paths.is_empty();

    let mut remaining_bytes = MAX_FINGERPRINT_BYTES;
    let mut fingerprints = BTreeMap::new();
    let mut observations = BTreeMap::new();
    let skip_fingerprinting = mode == LeaseMode::CleanStep
        && (has_active_operation || has_tracked_changes || has_obstructions);
    if !skip_fingerprinting {
        let paths_to_fingerprint: Vec<&Vec<u8>> = match mode {
            LeaseMode::Full | LeaseMode::ConfirmedMergeStep => tracked_dirty_paths
                .iter()
                .chain(untracked_paths.iter())
                .chain(obstruction_paths.iter())
                .collect(),
            LeaseMode::CleanStep => tracked_dirty_paths
                .iter()
                .chain(obstruction_paths.iter())
                .collect(),
        };
        for raw_path in paths_to_fingerprint {
            if fingerprints.contains_key(raw_path) {
                continue;
            }
            let path = git_path(raw_path)?;
            let (fingerprint, observation) =
                fingerprint_with_budget(&scope.workdir, &path, &mut remaining_bytes)?;
            fingerprints.insert(raw_path.clone(), fingerprint);
            observations.insert(raw_path.clone(), observation);
        }
    }
    run_after_fingerprint_test_hook();

    let mut full = Sha256::new();
    let hashed_records = match mode {
        LeaseMode::Full | LeaseMode::ConfirmedMergeStep => {
            hash_field(&mut full, b"gitlane-hard-reset-v2");
            &semantic_records
        }
        LeaseMode::CleanStep => {
            hash_field(&mut full, b"gitlane-clean-merge-step-v1");
            full.update([u8::from(has_active_operation)]);
            &tracked_records
        }
    };
    hash_scope(&mut full, &scope);
    // Flipping core.ignorecase changes which paths count as obstructions, so it
    // belongs in the token: the preview expires rather than silently leasing a
    // different set than the write would compute.
    full.update([u8::from(case_insensitive)]);
    hash_head(
        &mut full,
        expected_head_branch.as_deref(),
        expected_head_oid.as_deref(),
        expected_head_tree_oid.as_deref(),
    );
    hash_field(&mut full, target_tree_oid.as_bytes());
    full.update(index_digest);
    full.update(u64_from_usize(hashed_records.len()).to_le_bytes());
    for record in hashed_records {
        hash_field(&mut full, record);
    }
    full.update(u64_from_usize(obstruction_paths.len()).to_le_bytes());
    for raw_path in &obstruction_paths {
        hash_field(&mut full, raw_path);
    }
    full.update(u64_from_usize(fingerprints.len()).to_le_bytes());
    for (raw_path, fingerprint) in &fingerprints {
        hash_field(&mut full, raw_path);
        let label = String::from_utf8_lossy(raw_path);
        fingerprint_into(&mut full, fingerprint, &label)?;
    }
    hash_field(&mut full, target_oid.as_bytes());

    Ok(HardResetSnapshot {
        expected_state: format!("v2:{}", URL_SAFE_NO_PAD.encode(full.finalize())),
        expected_head_branch,
        expected_head_oid,
        target_oid: target_oid.to_string(),
        has_active_operation,
        has_tracked_changes,
        has_obstructions,
        scope,
        observations,
    })
}

fn capture_stable(
    repo: &str,
    target_oid: &str,
    mode: LeaseMode,
) -> Result<HardResetSnapshot, String> {
    let initial = capture_once(repo, target_oid, mode)?;
    run_capture_test_hook();
    let fresh = capture_once(repo, target_oid, mode)?;
    if initial.expected_state != fresh.expected_state
        || initial.expected_head_branch != fresh.expected_head_branch
        || initial.expected_head_oid != fresh.expected_head_oid
        || initial.target_oid != fresh.target_oid
    {
        return Err(
            "The repository changed while GitLane was preparing the hard-reset preview. Try again."
                .to_string(),
        );
    }
    validate_observations(&fresh)?;
    Ok(fresh)
}

/// Capture the opaque exact-state lease shown by a hard-reset confirmation.
pub(in crate::git::write) fn capture(
    repo: &str,
    target_oid: &str,
) -> Result<(String, Option<String>, Option<String>), String> {
    let snapshot = capture_stable(repo, target_oid, LeaseMode::Full)?;
    Ok((
        snapshot.expected_state,
        snapshot.expected_head_branch,
        snapshot.expected_head_oid,
    ))
}

/// Captured lease plus cleanliness facts derived from the exact same snapshot.
pub(in crate::git::write) struct CleanHardResetLease {
    pub(in crate::git::write) expected_state: String,
    pub(in crate::git::write) has_tracked_changes: bool,
    pub(in crate::git::write) has_obstructions: bool,
}

/// Capture a clean-step lease and verify no repository operation is active and
/// HEAD still matches the caller's original branch and commit OID.
pub(in crate::git::write) fn capture_for_expected_head(
    repo: &str,
    target_oid: &str,
    expected_branch: &str,
    expected_head_oid: &str,
) -> Result<CleanHardResetLease, WriteError> {
    let snapshot = capture_stable(repo, target_oid, LeaseMode::CleanStep)?;
    if snapshot.has_active_operation {
        return Err(WriteError::stale(
            "Cannot step while a repository operation is in progress.",
        ));
    }
    if snapshot.expected_head_branch.as_deref() != Some(expected_branch)
        || snapshot.expected_head_oid.as_deref() != Some(expected_head_oid)
    {
        return Err(stale_lease());
    }
    Ok(CleanHardResetLease {
        expected_state: snapshot.expected_state,
        has_tracked_changes: snapshot.has_tracked_changes,
        has_obstructions: snapshot.has_obstructions,
    })
}

/// Hard reset leases the already-checked-out worktree. Reject a named source
/// that is not HEAD so preview cannot describe one branch while fingerprinting
/// another (GL-302 review).
pub(in crate::git::write) fn ensure_source_is_checked_out(
    repo: &str,
    source: &str,
) -> Result<(), String> {
    if source == "HEAD" {
        return Ok(());
    }
    match super::super::head::current_branch(repo) {
        Some(branch) if branch == source => Ok(()),
        _ => Err(format!(
            "Hard reset requires '{source}' to already be checked out. Check it out, then preview again."
        )),
    }
}

/// Re-capture and reject any drift immediately before `git reset --hard`.
/// Callers must finish tip/HEAD preparation first so this sits at the mutation
/// boundary (GL-302 review).
///
/// Only a *mismatch* proves the preview expired; a failed re-capture reports
/// [`UNVERIFIABLE_MESSAGE`] with the underlying cause instead, since it may be a
/// scope retarget (real drift) or an unreadable index (not drift at all).
///
/// Returns the [`ValidatedScope`] the check ran in — the caller must mutate
/// through it rather than through the repo path it started from.
pub(in crate::git::write) fn validate_at_mutation_boundary(
    repo: &str,
    target_oid: &str,
    expected_state: &str,
    expected_head_branch: Option<&str>,
    expected_head_oid: Option<&str>,
) -> Result<ValidatedScope, WriteError> {
    let snapshot = capture_once(repo, target_oid, LeaseMode::Full)
        .map_err(|error| format!("{UNVERIFIABLE_MESSAGE} {error}"))?;
    if snapshot.expected_state != expected_state
        || snapshot.expected_head_branch.as_deref() != expected_head_branch
        || snapshot.expected_head_oid.as_deref() != expected_head_oid
        || snapshot.target_oid != target_oid
    {
        return Err(stale_lease());
    }
    // Last, and deliberately cheap: rereads no content, so the gap between this
    // and `git reset --hard` stays as small as it can without a worktree lock.
    validate_observations(&snapshot)?;
    Ok(ValidatedScope(snapshot.scope))
}

/// Re-capture a clean-step lease immediately before `git reset --hard`,
/// rejecting active operations, dirtiness, obstructions, or any drift.
pub(in crate::git::write) fn validate_clean_at_mutation_boundary(
    repo: &str,
    target_oid: &str,
    expected_state: &str,
    expected_branch: &str,
    expected_head_oid: &str,
) -> Result<ValidatedScope, WriteError> {
    let snapshot = capture_once(repo, target_oid, LeaseMode::CleanStep)
        .map_err(|error| format!("{UNVERIFIABLE_MESSAGE} {error}"))?;
    if snapshot.has_active_operation {
        return Err(WriteError::stale(
            "Cannot step while a repository operation is in progress.",
        ));
    }
    if snapshot.has_tracked_changes
        || snapshot.has_obstructions
        || snapshot.expected_state != expected_state
        || snapshot.expected_head_branch.as_deref() != Some(expected_branch)
        || snapshot.expected_head_oid.as_deref() != Some(expected_head_oid)
        || snapshot.target_oid != target_oid
    {
        return Err(stale_lease());
    }
    validate_observations(&snapshot)?;
    Ok(ValidatedScope(snapshot.scope))
}

/// Re-capture a confirmed merge-history reset lease immediately before
/// `git reset --hard`, validating the exact `gitlane-hard-reset-v2` token from
/// `preview_reset` while also rejecting active repository operations.
pub(in crate::git::write) fn validate_confirmed_merge_step_at_mutation_boundary(
    repo: &str,
    target_oid: &str,
    expected_state: &str,
    expected_branch: &str,
    expected_head_oid: &str,
) -> Result<ValidatedScope, WriteError> {
    let snapshot = capture_once(repo, target_oid, LeaseMode::ConfirmedMergeStep)
        .map_err(|error| format!("{UNVERIFIABLE_MESSAGE} {error}"))?;
    if snapshot.has_active_operation {
        return Err(WriteError::stale(
            "Cannot step while a repository operation is in progress.",
        ));
    }
    if snapshot.expected_state != expected_state
        || snapshot.expected_head_branch.as_deref() != Some(expected_branch)
        || snapshot.expected_head_oid.as_deref() != Some(expected_head_oid)
        || snapshot.target_oid != target_oid
    {
        return Err(stale_lease());
    }
    validate_observations(&snapshot)?;
    Ok(ValidatedScope(snapshot.scope))
}
