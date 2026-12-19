//! Integration tests for guarded clean local merge Back/Forward steps.

mod guards;

use super::super::support::*;
use crate::git::read::list_merge_history;
use crate::git::types::{
    MergeHistoryStepOutcome, MergeHistoryStepRequest, MergeStepConfirmReason, MergeStepDirection,
};

fn setup_repo_with_feature(
    tag: &str,
    branch: &str,
    file: &str,
    content: &str,
) -> (TempRepo, String, String) {
    let (repo, base) = repo_with_base_commit(tag);
    repo.git_ok(&["checkout", "-q", "-b", branch]);
    std::fs::write(repo.0.join(file), content).unwrap();
    repo.git_ok(&["add", file]);
    repo.git_ok(&["commit", "-q", "-m", &format!("add {file}")]);
    let feat_oid = rev_parse(&repo, branch);
    repo.git_ok(&["checkout", "-q", "main"]);
    (repo, base, feat_oid)
}

fn step(
    repo: &TempRepo,
    expected_branch: &str,
    expected_head_oid: &str,
    target_oid: &str,
    direction: MergeStepDirection,
) -> Result<MergeHistoryStepOutcome, crate::git::write::error::WriteError> {
    step_merge_history(
        repo.path(),
        &MergeHistoryStepRequest {
            expected_branch: expected_branch.to_string(),
            expected_head_oid: expected_head_oid.to_string(),
            target_oid: target_oid.to_string(),
            direction,
            confirmed_state: None,
        },
    )
}

fn step_confirmed(
    repo: &TempRepo,
    expected_branch: &str,
    expected_head_oid: &str,
    target_oid: &str,
    direction: MergeStepDirection,
    confirmed_state: &str,
) -> Result<MergeHistoryStepOutcome, crate::git::write::error::WriteError> {
    step_merge_history(
        repo.path(),
        &MergeHistoryStepRequest {
            expected_branch: expected_branch.to_string(),
            expected_head_oid: expected_head_oid.to_string(),
            target_oid: target_oid.to_string(),
            direction,
            confirmed_state: Some(confirmed_state.to_string()),
        },
    )
}

#[test]
fn clean_back_and_forward_round_trip_preserves_exact_merge_oid_and_files() {
    let (repo, base, feat_oid) =
        setup_repo_with_feature("ms-roundtrip", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .expect("merge feat-a into main");
    let merge_oid = rev_parse(&repo, "main");
    assert!(repo.0.join("a.txt").is_file());

    let outcome = step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back)
        .expect("clean back succeeds");
    assert!(matches!(outcome, MergeHistoryStepOutcome::Applied { .. }));
    assert_eq!(rev_parse(&repo, "HEAD"), base);
    assert!(!repo.0.join("a.txt").exists());
    assert!(repo.git(&["status", "--porcelain"]).stdout.is_empty());

    let outcome = step(
        &repo,
        "main",
        &base,
        &merge_oid,
        MergeStepDirection::Forward,
    )
    .expect("clean forward succeeds");
    assert!(matches!(outcome, MergeHistoryStepOutcome::Applied { .. }));
    assert_eq!(rev_parse(&repo, "HEAD"), merge_oid);
    assert_eq!(
        std::fs::read_to_string(repo.0.join("a.txt")).unwrap(),
        "alpha\n"
    );
}

#[test]
fn consecutive_merges_step_back_twice_and_forward_twice_in_order() {
    let (repo, base, fa) = setup_repo_with_feature("ms-consec", "feat-a", "a.txt", "a\n");
    merge_into(repo.path(), "refs/heads/feat-a", &fa, Some("main"), &base).unwrap();
    let m1 = rev_parse(&repo, "main");

    repo.git_ok(&["checkout", "-q", "-b", "feat-b", &m1]);
    std::fs::write(repo.0.join("b.txt"), "b\n").unwrap();
    repo.git_ok(&["add", "b.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "add b"]);
    let fb = rev_parse(&repo, "feat-b");
    repo.git_ok(&["checkout", "-q", "main"]);
    merge_into(repo.path(), "refs/heads/feat-b", &fb, Some("main"), &m1).unwrap();
    let m2 = rev_parse(&repo, "main");

    step(&repo, "main", &m2, &m1, MergeStepDirection::Back).unwrap();
    assert_eq!(rev_parse(&repo, "HEAD"), m1);
    assert!(!repo.0.join("b.txt").exists());

    step(&repo, "main", &m1, &base, MergeStepDirection::Back).unwrap();
    assert_eq!(rev_parse(&repo, "HEAD"), base);
    assert!(!repo.0.join("a.txt").exists());

    step(&repo, "main", &base, &m1, MergeStepDirection::Forward).unwrap();
    assert_eq!(rev_parse(&repo, "HEAD"), m1);
    assert!(repo.0.join("a.txt").is_file());

    step(&repo, "main", &m1, &m2, MergeStepDirection::Forward).unwrap();
    assert_eq!(rev_parse(&repo, "HEAD"), m2);
    assert!(repo.0.join("b.txt").is_file());
}

#[test]
fn terminal_git_merge_can_step_back_and_forward() {
    let (repo, base, _fa) = setup_repo_with_feature("ms-terminal", "topic", "t.txt", "topic\n");
    repo.git_ok(&["merge", "--no-ff", "--no-edit", "topic"]);
    let merge_oid = rev_parse(&repo, "HEAD");

    let history = list_merge_history(repo.path(), 20).unwrap();
    assert_eq!(history.steps.len(), 1);
    assert_eq!(history.steps[0].source, "topic");
    assert_eq!(history.steps[0].before_oid, base);
    assert_eq!(history.steps[0].after_oid, merge_oid);

    step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back).unwrap();
    assert_eq!(rev_parse(&repo, "HEAD"), base);
    step(
        &repo,
        "main",
        &base,
        &merge_oid,
        MergeStepDirection::Forward,
    )
    .unwrap();
    assert_eq!(rev_parse(&repo, "HEAD"), merge_oid);
}

#[test]
fn dirty_worktree_returns_needs_confirmation_without_mutating() {
    let (repo, base, feat_oid) = setup_repo_with_feature("ms-dirty", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .unwrap();
    let merge_oid = rev_parse(&repo, "main");
    std::fs::write(repo.0.join("a.txt"), "local edit\n").unwrap();

    let outcome = step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back)
        .expect("dirty check returns outcome");
    assert!(matches!(
        outcome,
        MergeHistoryStepOutcome::NeedsConfirmation {
            reason: MergeStepConfirmReason::DirtyWorktree
        }
    ));
    assert_eq!(rev_parse(&repo, "HEAD"), merge_oid);
    assert_eq!(
        std::fs::read_to_string(repo.0.join("a.txt")).unwrap(),
        "local edit\n"
    );
}

#[test]
fn untracked_obstruction_returns_needs_confirmation_without_deleting() {
    let (repo, base, feat_oid) =
        setup_repo_with_feature("ms-untracked", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .unwrap();
    let merge_oid = rev_parse(&repo, "main");
    step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back).unwrap();

    std::fs::write(repo.0.join("a.txt"), "keep me\n").unwrap();
    let outcome = step(
        &repo,
        "main",
        &base,
        &merge_oid,
        MergeStepDirection::Forward,
    )
    .expect("obstruction check returns outcome");
    assert!(matches!(
        outcome,
        MergeHistoryStepOutcome::NeedsConfirmation {
            reason: MergeStepConfirmReason::UntrackedObstructions
        }
    ));
    assert_eq!(rev_parse(&repo, "HEAD"), base);
    assert_eq!(
        std::fs::read_to_string(repo.0.join("a.txt")).unwrap(),
        "keep me\n"
    );
}

#[test]
fn stale_head_and_missing_target_oid_are_refused() {
    let (repo, base, feat_oid) = setup_repo_with_feature("ms-stale", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .unwrap();
    let merge_oid = rev_parse(&repo, "main");

    let stale = step(&repo, "main", &base, &feat_oid, MergeStepDirection::Back)
        .expect_err("stale expected head must fail");
    assert!(matches!(
        stale,
        crate::git::write::error::WriteError::StaleLease(_)
    ));

    let missing = step(
        &repo,
        "main",
        &merge_oid,
        "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
        MergeStepDirection::Back,
    );
    assert!(missing.is_err(), "missing target oid must fail");
}
