//! Rebase: the explicit source it uses instead of whatever is active.

use super::super::support::*;

#[test]
fn rebase_uses_explicit_source_instead_of_previously_active_branch() {
    let repo = TempRepo::new("rebase-explicit-source");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);

    std::fs::write(repo.0.join("base.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "base.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "base"]);
    repo.git_ok(&["checkout", "-q", "-b", "feature"]);
    std::fs::write(repo.0.join("feature.txt"), "feature\n").unwrap();
    repo.git_ok(&["add", "feature.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "feature work"]);

    repo.git_ok(&["checkout", "-q", "main"]);
    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main work"]);
    let main_tip = rev_parse(&repo, "main");

    repo.git_ok(&["checkout", "-q", "-b", "previously-active"]);
    std::fs::write(repo.0.join("active.txt"), "active\n").unwrap();
    repo.git_ok(&["add", "active.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "previously active work"]);
    let active_tip = rev_parse(&repo, "previously-active");

    let feature_tip = rev_parse(&repo, "feature");
    rebase(repo.path(), "feature", &feature_tip, &main_tip, None)
        .expect("rebase explicit source onto main");

    let head = repo.git(&["branch", "--show-current"]);
    assert!(head.status.success());
    assert_eq!(String::from_utf8_lossy(&head.stdout).trim(), "feature");
    assert_eq!(rev_parse(&repo, "feature^"), main_tip);
    assert_eq!(rev_parse(&repo, "previously-active"), active_tip);
    let active_is_feature_ancestor = repo.git(&[
        "merge-base",
        "--is-ancestor",
        "previously-active",
        "feature",
    ]);
    assert!(
        !active_is_feature_ancestor.status.success(),
        "the previously active branch must not become the rebase target"
    );
}

#[test]
fn rebase_keeps_detached_head_support_with_an_explicit_source() {
    let repo = TempRepo::new("rebase-detached-source");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);

    std::fs::write(repo.0.join("base.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "base.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "base"]);
    let base = rev_parse(&repo, "HEAD");

    repo.git_ok(&["checkout", "-q", "--detach", &base]);
    std::fs::write(repo.0.join("detached.txt"), "detached\n").unwrap();
    repo.git_ok(&["add", "detached.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "detached work"]);
    let detached_tip = rev_parse(&repo, "HEAD");

    repo.git_ok(&["checkout", "-q", "main"]);
    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main work"]);
    let main_tip = rev_parse(&repo, "main");
    repo.git_ok(&["checkout", "-q", "--detach", &detached_tip]);

    rebase(repo.path(), "HEAD", &detached_tip, &main_tip, None)
        .expect("rebase detached HEAD onto main");

    let head = repo.git(&["branch", "--show-current"]);
    assert!(head.status.success());
    assert!(head.stdout.is_empty(), "HEAD should remain detached");
    assert_eq!(rev_parse(&repo, "HEAD^"), main_tip);
    let message = repo.git(&["log", "-1", "--format=%s"]);
    assert!(message.status.success());
    assert_eq!(
        String::from_utf8_lossy(&message.stdout).trim(),
        "detached work"
    );
}

#[test]
fn rebase_explicit_source_prefers_a_local_branch_over_same_named_tag() {
    let repo = TempRepo::new("rebase-ambiguous-source");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);

    std::fs::write(repo.0.join("base.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "base.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "base"]);
    repo.git_ok(&["tag", "feature"]);
    repo.git_ok(&["checkout", "-q", "-b", "feature"]);
    std::fs::write(repo.0.join("feature.txt"), "feature\n").unwrap();
    repo.git_ok(&["add", "feature.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "feature work"]);

    repo.git_ok(&["checkout", "-q", "main"]);
    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main work"]);
    let main_tip = rev_parse(&repo, "main");

    let feature_tip = rev_parse(&repo, "refs/heads/feature");
    rebase(repo.path(), "feature", &feature_tip, &main_tip, None)
        .expect("rebase the branch, not its tag");

    let head = repo.git(&["branch", "--show-current"]);
    assert!(head.status.success());
    assert_eq!(String::from_utf8_lossy(&head.stdout).trim(), "feature");
    assert_eq!(rev_parse(&repo, "refs/heads/feature^"), main_tip);
}

#[test]
fn rebase_delegates_to_linked_worktree_without_touching_main_worktree() {
    let (repo, linked) = repo_with_feature_worktree("rebase-linked-wt");
    std::fs::write(linked.0.join("feature.txt"), "feature\n").unwrap();
    git_ok_at(&linked.0, &["add", "feature.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "feature work"]);

    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main work"]);
    let main_tip = rev_parse(&repo, "main");
    let feature_tip = rev_parse(&repo, "feature");

    // Leave a dirty file in main to prove main's working tree is never touched.
    std::fs::write(repo.0.join("uncommitted.txt"), "stay put\n").unwrap();

    rebase(
        repo.path(),
        "feature",
        &feature_tip,
        &main_tip,
        Some(linked.as_str()),
    )
    .expect("rebase branch checked out in linked worktree");

    let main_head = repo.git(&["branch", "--show-current"]);
    assert_eq!(String::from_utf8_lossy(&main_head.stdout).trim(), "main");
    assert_eq!(rev_parse(&repo, "HEAD"), main_tip);
    assert_eq!(
        std::fs::read_to_string(repo.0.join("uncommitted.txt")).unwrap(),
        "stay put\n"
    );

    let linked_head = git_at(&linked.0, &["branch", "--show-current"]);
    assert_eq!(
        String::from_utf8_lossy(&linked_head.stdout).trim(),
        "feature"
    );
    assert_eq!(rev_parse(&repo, "feature^"), main_tip);
    assert!(linked.0.join("main.txt").exists());
}

#[test]
fn rebase_in_linked_worktree_refuses_when_linked_worktree_is_dirty() {
    let (repo, linked) = repo_with_feature_worktree("rebase-linked-dirty");
    std::fs::write(linked.0.join("feature.txt"), "feature\n").unwrap();
    git_ok_at(&linked.0, &["add", "feature.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "feature work"]);

    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main work"]);
    let main_tip = rev_parse(&repo, "main");
    let feature_tip = rev_parse(&repo, "feature");

    // Dirty tracked file in linked worktree causes git rebase to refuse.
    std::fs::write(linked.0.join("file.txt"), "dirty local edit\n").unwrap();

    let err = rebase(
        repo.path(),
        "feature",
        &feature_tip,
        &main_tip,
        Some(linked.as_str()),
    )
    .expect_err("dirty linked worktree should refuse rebase")
    .to_string();
    assert!(!err.is_empty());
    assert_eq!(rev_parse(&repo, "feature"), feature_tip);
    assert_eq!(rev_parse(&repo, "HEAD"), main_tip);
    assert_eq!(
        std::fs::read_to_string(linked.0.join("file.txt")).unwrap(),
        "dirty local edit\n"
    );
}

#[test]
fn rebase_in_linked_worktree_refuses_when_active_operation_exists() {
    let (repo, linked) = repo_with_feature_worktree("rebase-linked-active-op");
    std::fs::write(repo.0.join("shared.txt"), "main version\n").unwrap();
    repo.git_ok(&["add", "shared.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main shared"]);
    let main_tip = rev_parse(&repo, "main");

    // Create a conflicting commit on feature and start a paused rebase inside linked.
    std::fs::write(linked.0.join("shared.txt"), "feature version\n").unwrap();
    git_ok_at(&linked.0, &["add", "shared.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "feature shared"]);
    let feature_tip = rev_parse(&repo, "feature");

    let conflict_out = git_at(&linked.0, &["rebase", &main_tip]);
    assert!(
        !conflict_out.status.success(),
        "rebase should pause on conflict"
    );

    let err = rebase(
        repo.path(),
        "feature",
        &feature_tip,
        &main_tip,
        Some(linked.as_str()),
    )
    .expect_err("active rebase claim should refuse second rebase")
    .to_string();
    assert!(
        err.contains("being rebased") || err.contains("already in progress"),
        "got: {err}"
    );
    assert_eq!(rev_parse(&repo, "HEAD"), main_tip);
}

#[test]
fn rebase_rejects_when_expected_worktree_switched_branches_without_switching_active_checkout() {
    let (repo, linked) = repo_with_feature_worktree("rebase-wt-switched");
    std::fs::write(linked.0.join("feature.txt"), "feature\n").unwrap();
    git_ok_at(&linked.0, &["add", "feature.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "feature work"]);

    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main work"]);
    let main_tip = rev_parse(&repo, "main");
    let feature_tip = rev_parse(&repo, "feature");

    // Linked worktree switches away from `feature`, leaving `feature`'s OID intact.
    git_ok_at(&linked.0, &["checkout", "-q", "--detach"]);

    let err = rebase(
        repo.path(),
        "feature",
        &feature_tip,
        &main_tip,
        Some(linked.as_str()),
    )
    .expect_err("ownership change must be rejected instead of switching active checkout")
    .to_string();
    assert!(
        err.contains("no longer checked out") && err.contains("Refresh and try again."),
        "got: {err}"
    );
    let main_head = repo.git(&["branch", "--show-current"]);
    assert_eq!(String::from_utf8_lossy(&main_head.stdout).trim(), "main");
    assert_eq!(rev_parse(&repo, "HEAD"), main_tip);
    assert_eq!(rev_parse(&repo, "feature"), feature_tip);
}

#[test]
fn rebase_rejects_when_expected_worktree_was_removed_without_switching_active_checkout() {
    let (repo, linked) = repo_with_feature_worktree("rebase-wt-removed");
    std::fs::write(linked.0.join("feature.txt"), "feature\n").unwrap();
    git_ok_at(&linked.0, &["add", "feature.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "feature work"]);

    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main work"]);
    let main_tip = rev_parse(&repo, "main");
    let feature_tip = rev_parse(&repo, "feature");

    repo.git_ok(&["worktree", "remove", "--force", linked.as_str()]);

    let err = rebase(
        repo.path(),
        "feature",
        &feature_tip,
        &main_tip,
        Some(linked.as_str()),
    )
    .expect_err("removed worktree must be rejected instead of switching active checkout")
    .to_string();
    assert!(
        err.contains("No worktree is registered") && err.contains("Refresh and try again."),
        "got: {err}"
    );
    let main_head = repo.git(&["branch", "--show-current"]);
    assert_eq!(String::from_utf8_lossy(&main_head.stdout).trim(), "main");
    assert_eq!(rev_parse(&repo, "HEAD"), main_tip);
    assert_eq!(rev_parse(&repo, "feature"), feature_tip);
}

#[test]
fn rebase_in_linked_worktree_refuses_dirty_worktree_even_with_autostash_enabled() {
    let (repo, linked) = repo_with_feature_worktree("rebase-linked-autostash");
    repo.git_ok(&["config", "rebase.autoStash", "true"]);
    std::fs::write(linked.0.join("feature.txt"), "feature\n").unwrap();
    git_ok_at(&linked.0, &["add", "feature.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "feature work"]);

    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main work"]);
    let main_tip = rev_parse(&repo, "main");
    let feature_tip = rev_parse(&repo, "feature");

    std::fs::write(linked.0.join("file.txt"), "dirty local edit\n").unwrap();

    let err = rebase(
        repo.path(),
        "feature",
        &feature_tip,
        &main_tip,
        Some(linked.as_str()),
    )
    .expect_err("dirty linked worktree must refuse even with rebase.autoStash=true")
    .to_string();
    assert!(!err.is_empty());
    assert_eq!(rev_parse(&repo, "feature"), feature_tip);
    assert_eq!(rev_parse(&repo, "HEAD"), main_tip);
    assert_eq!(
        std::fs::read_to_string(linked.0.join("file.txt")).unwrap(),
        "dirty local edit\n"
    );
}

#[test]
fn rebase_rejects_when_unowned_branch_was_checked_out_in_other_worktree() {
    let (repo, linked) = repo_with_feature_worktree("rebase-newly-claimed");
    std::fs::write(linked.0.join("feature.txt"), "feature\n").unwrap();
    git_ok_at(&linked.0, &["add", "feature.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "feature work"]);

    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main work"]);
    let main_tip = rev_parse(&repo, "main");
    let feature_tip = rev_parse(&repo, "feature");

    let err = rebase(repo.path(), "feature", &feature_tip, &main_tip, None)
        .expect_err("newly claimed branch must be rejected when no expected worktree was passed")
        .to_string();
    assert!(
        err.contains("checked out") && err.contains("Refresh and try again."),
        "got: {err}"
    );
    assert_eq!(rev_parse(&repo, "HEAD"), main_tip);
    assert_eq!(rev_parse(&repo, "feature"), feature_tip);
}
