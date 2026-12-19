//! Race, active-operation, untracked-budget, and confirmed-step regression
//! tests for local merge Back/Forward steps.

use super::{
    MergeHistoryStepOutcome, MergeStepConfirmReason, MergeStepDirection, ResetMode, TempRepo,
    merge_into, preview_reset, rev_parse, setup_repo_with_feature, step, step_confirmed,
};

#[test]
fn tracked_edit_between_preflight_and_capture_returns_needs_confirmation() {
    let (repo, base, feat_oid) =
        setup_repo_with_feature("ms-edit-before-capture", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .unwrap();
    let merge_oid = rev_parse(&repo, "main");
    let tracked = repo.0.join("a.txt");

    crate::git::write::history::set_merge_step_before_capture_test_hook(move || {
        std::fs::write(&tracked, "concurrent edit\n").unwrap();
    });

    let outcome = step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back)
        .expect("late tracked edit returns needs confirmation");
    assert!(matches!(
        outcome,
        MergeHistoryStepOutcome::NeedsConfirmation {
            reason: MergeStepConfirmReason::DirtyWorktree
        }
    ));
    assert_eq!(rev_parse(&repo, "HEAD"), merge_oid);
    assert_eq!(
        std::fs::read_to_string(repo.0.join("a.txt")).unwrap(),
        "concurrent edit\n"
    );
}

#[test]
fn head_move_between_preflight_and_capture_is_rejected_as_stale() {
    let (repo, base, feat_oid) =
        setup_repo_with_feature("ms-head-before-capture", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .unwrap();
    let merge_oid = rev_parse(&repo, "main");
    let path_copy = repo.0.clone();

    crate::git::write::history::set_merge_step_before_capture_test_hook(move || {
        let moved = TempRepo(path_copy);
        std::fs::write(moved.0.join("extra.txt"), "extra\n").unwrap();
        moved.git_ok(&["add", "extra.txt"]);
        moved.git_ok(&["commit", "-q", "-m", "concurrent commit"]);
        std::mem::forget(moved);
    });

    let err = step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back)
        .expect_err("head move before capture must fail stale");
    assert!(matches!(
        err,
        crate::git::write::error::WriteError::StaleLease(_)
    ));
    assert_ne!(rev_parse(&repo, "HEAD"), base);
    assert!(repo.0.join("extra.txt").is_file());
}

#[test]
fn tracked_edit_between_capture_and_mutation_boundary_is_rejected_as_stale() {
    let (repo, base, feat_oid) =
        setup_repo_with_feature("ms-edit-before-mutation", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .unwrap();
    let merge_oid = rev_parse(&repo, "main");
    let tracked = repo.0.join("a.txt");

    crate::git::write::hard_reset_lease::set_hard_reset_before_mutation_test_hook(move || {
        std::fs::write(&tracked, "late edit\n").unwrap();
    });

    let err = step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back)
        .expect_err("edit before mutation boundary must fail stale");
    assert!(matches!(
        err,
        crate::git::write::error::WriteError::StaleLease(_)
    ));
    assert_eq!(rev_parse(&repo, "HEAD"), merge_oid);
    assert_eq!(
        std::fs::read_to_string(repo.0.join("a.txt")).unwrap(),
        "late edit\n"
    );
}

#[test]
fn unrelated_untracked_file_allows_clean_step_and_stays_intact() {
    let (repo, base, feat_oid) =
        setup_repo_with_feature("ms-unrelated-untracked", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .unwrap();
    let merge_oid = rev_parse(&repo, "main");
    std::fs::write(repo.0.join("notes.tmp"), "keep untouched\n").unwrap();

    let outcome = step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back)
        .expect("unrelated untracked file must not block clean step");
    assert!(matches!(outcome, MergeHistoryStepOutcome::Applied { .. }));
    assert_eq!(rev_parse(&repo, "HEAD"), base);
    assert!(!repo.0.join("a.txt").exists());
    assert_eq!(
        std::fs::read_to_string(repo.0.join("notes.tmp")).unwrap(),
        "keep untouched\n"
    );
}

#[test]
fn pending_merge_with_clean_porcelain_is_refused() {
    let (repo, base, feat_oid) =
        setup_repo_with_feature("ms-pending-merge", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .unwrap();
    let merge_oid = rev_parse(&repo, "main");

    // Divergent branch so `git merge --no-commit -s ours` enters a pending
    // merge state with clean porcelain status and no index conflicts.
    repo.git_ok(&["checkout", "-q", "-b", "side", &base]);
    std::fs::write(repo.0.join("side.txt"), "side\n").unwrap();
    repo.git_ok(&["add", "side.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "side commit"]);
    repo.git_ok(&["checkout", "-q", "main"]);
    repo.git_ok(&["merge", "--no-commit", "-s", "ours", "side"]);

    assert!(repo.git(&["status", "--porcelain"]).stdout.is_empty());
    assert!(repo.0.join(".git/MERGE_HEAD").is_file());

    let err = step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back)
        .expect_err("pending merge must be rejected");
    assert!(matches!(
        err,
        crate::git::write::error::WriteError::StaleLease(_)
    ));
    assert_eq!(rev_parse(&repo, "HEAD"), merge_oid);
    assert!(repo.0.join(".git/MERGE_HEAD").is_file());
}

#[test]
fn pending_merge_started_between_capture_and_mutation_boundary_is_refused() {
    let (repo, base, feat_oid) =
        setup_repo_with_feature("ms-pending-merge-race", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .unwrap();
    let merge_oid = rev_parse(&repo, "main");

    repo.git_ok(&["checkout", "-q", "-b", "side", &base]);
    std::fs::write(repo.0.join("side.txt"), "side\n").unwrap();
    repo.git_ok(&["add", "side.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "side commit"]);
    repo.git_ok(&["checkout", "-q", "main"]);

    let path_copy = repo.0.clone();
    crate::git::write::hard_reset_lease::set_hard_reset_before_mutation_test_hook(move || {
        let racing = TempRepo(path_copy);
        racing.git_ok(&["merge", "--no-commit", "-s", "ours", "side"]);
        std::mem::forget(racing);
    });

    let err = step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back)
        .expect_err("late pending merge must be rejected at mutation boundary");
    assert!(matches!(
        err,
        crate::git::write::error::WriteError::StaleLease(_)
    ));
    assert_eq!(rev_parse(&repo, "HEAD"), merge_oid);
    assert!(repo.0.join(".git/MERGE_HEAD").is_file());
}

#[test]
fn oversized_unrelated_untracked_file_allows_clean_step_and_stays_intact() {
    let (repo, base, feat_oid) =
        setup_repo_with_feature("ms-large-untracked", "feat-a", "a.txt", "alpha\n");
    merge_into(
        repo.path(),
        "refs/heads/feat-a",
        &feat_oid,
        Some("main"),
        &base,
    )
    .unwrap();
    let merge_oid = rev_parse(&repo, "main");

    let big_path = repo.0.join("archive.bin");
    let big_len = 260 * 1024 * 1024u64;
    let file = std::fs::File::create(&big_path).unwrap();
    file.set_len(big_len).unwrap();
    drop(file);

    let outcome = step(&repo, "main", &merge_oid, &base, MergeStepDirection::Back)
        .expect("large unrelated untracked file must not consume fingerprint budget");
    assert!(matches!(outcome, MergeHistoryStepOutcome::Applied { .. }));
    assert_eq!(rev_parse(&repo, "HEAD"), base);
    assert!(!repo.0.join("a.txt").exists());
    assert_eq!(std::fs::metadata(&big_path).unwrap().len(), big_len);
}

#[test]
fn confirmed_merge_step_applies_non_adjacent_reset_with_preview_lease() {
    let (repo, base, fa) = setup_repo_with_feature("ms-confirmed-ok", "feat-a", "a.txt", "a\n");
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

    let preview = preview_reset(repo.path(), &base, ResetMode::Hard, "main")
        .expect("preview reset captures hard lease");
    let lease = preview.expected_state.expect("hard reset lease present");

    let outcome = step_confirmed(&repo, "main", &m2, &base, MergeStepDirection::Back, &lease)
        .expect("confirmed non-adjacent reset succeeds");
    assert!(matches!(outcome, MergeHistoryStepOutcome::Applied { .. }));
    assert_eq!(rev_parse(&repo, "HEAD"), base);
    assert!(!repo.0.join("a.txt").exists());
    assert!(!repo.0.join("b.txt").exists());
}

#[test]
fn confirmed_merge_step_rejects_pending_merge_started_after_preview() {
    let (repo, base, fa) = setup_repo_with_feature("ms-confirmed-merge", "feat-a", "a.txt", "a\n");
    merge_into(repo.path(), "refs/heads/feat-a", &fa, Some("main"), &base).unwrap();
    let m1 = rev_parse(&repo, "main");

    repo.git_ok(&["checkout", "-q", "-b", "feat-b", &m1]);
    std::fs::write(repo.0.join("b.txt"), "b\n").unwrap();
    repo.git_ok(&["add", "b.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "add b"]);
    let fb = rev_parse(&repo, "feat-b");
    repo.git_ok(&["checkout", "-q", "-b", "side", &base]);
    std::fs::write(repo.0.join("side.txt"), "side\n").unwrap();
    repo.git_ok(&["add", "side.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "side commit"]);
    repo.git_ok(&["checkout", "-q", "main"]);
    merge_into(repo.path(), "refs/heads/feat-b", &fb, Some("main"), &m1).unwrap();
    let m2 = rev_parse(&repo, "main");

    // 1. Preview non-adjacent Back while the repository is clean.
    let preview = preview_reset(repo.path(), &base, ResetMode::Hard, "main")
        .expect("preview reset captures hard lease");
    let lease = preview.expected_state.expect("hard reset lease present");

    // 2. Start an external pending merge with unchanged HEAD and clean porcelain.
    repo.git_ok(&["merge", "--no-commit", "-s", "ours", "side"]);
    assert!(repo.git(&["status", "--porcelain"]).stdout.is_empty());
    assert!(repo.0.join(".git/MERGE_HEAD").is_file());
    assert_eq!(rev_parse(&repo, "HEAD"), m2);

    // 3. Accepting the stale confirmation must fail closed and preserve MERGE_HEAD.
    let err = step_confirmed(&repo, "main", &m2, &base, MergeStepDirection::Back, &lease)
        .expect_err("confirmed merge undo must reject pending merge");
    assert!(matches!(
        err,
        crate::git::write::error::WriteError::StaleLease(_)
    ));
    assert_eq!(rev_parse(&repo, "HEAD"), m2);
    assert!(repo.0.join(".git/MERGE_HEAD").is_file());
}
