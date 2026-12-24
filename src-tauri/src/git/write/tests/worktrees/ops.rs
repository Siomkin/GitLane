//! Rebase and fast-forward operations on detached registered worktrees.

use super::super::support::*;
use crate::git::conflicts::operation_status;
use crate::git::types::OperationKind;

#[test]
fn rebase_worktree_replays_detached_worktree_onto_target() {
    let (repo, linked) = repo_with_feature_worktree("wt-rebase-detached");
    git_ok_at(&linked.0, &["checkout", "-q", "--detach"]);
    std::fs::write(linked.0.join("detached.txt"), "detached work\n").unwrap();
    git_ok_at(&linked.0, &["add", "detached.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "detached commit"]);
    let detached_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();

    std::fs::write(repo.0.join("main.txt"), "main work\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main commit"]);
    let main_tip = rev_parse(&repo, "main");

    rebase_worktree(repo.path(), linked.as_str(), &detached_head, &main_tip)
        .expect("rebase detached worktree onto main");

    assert!(is_detached(&linked.0), "worktree HEAD must remain detached");
    let new_parent = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD^"]).stdout)
        .trim()
        .to_string();
    assert_eq!(new_parent, main_tip);
    assert!(linked.0.join("main.txt").exists());
    assert!(linked.0.join("detached.txt").exists());
    assert_eq!(rev_parse(&repo, "HEAD"), main_tip);
}

#[test]
fn fast_forward_worktree_advances_detached_head_to_descendant() {
    let (repo, linked) = repo_with_feature_worktree("wt-ff-detached");
    git_ok_at(&linked.0, &["checkout", "-q", "--detach"]);
    let base_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();

    std::fs::write(repo.0.join("main.txt"), "forward\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "advance main"]);
    let main_tip = rev_parse(&repo, "main");

    fast_forward_worktree(repo.path(), linked.as_str(), &base_head, &main_tip)
        .expect("fast-forward detached worktree to descendant");

    assert!(is_detached(&linked.0), "worktree HEAD must remain detached");
    let new_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();
    assert_eq!(new_head, main_tip);
    assert!(linked.0.join("main.txt").exists());
}

#[test]
fn rebase_worktree_rejects_stale_head() {
    let (repo, linked) = repo_with_feature_worktree("wt-rebase-stale");
    git_ok_at(&linked.0, &["checkout", "-q", "--detach"]);
    let stale_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();

    std::fs::write(linked.0.join("moved.txt"), "moved\n").unwrap();
    git_ok_at(&linked.0, &["add", "moved.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "moved detached head"]);
    let live_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();

    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main"]);
    let main_tip = rev_parse(&repo, "main");

    let err = rebase_worktree(repo.path(), linked.as_str(), &stale_head, &main_tip)
        .expect_err("stale detached HEAD should be rejected")
        .to_string();
    assert!(err.contains("HEAD changed"), "got: {err}");
    let after_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();
    assert_eq!(after_head, live_head);
}

#[test]
fn rebase_and_fast_forward_worktree_reject_unregistered_path() {
    let (repo, _linked) = repo_with_feature_worktree("wt-unregistered");
    let bogus = LinkedDir::new("wt-unregistered-bogus");
    std::fs::create_dir_all(&bogus.0).unwrap();
    let main_tip = rev_parse(&repo, "main");

    let err_rebase = rebase_worktree(repo.path(), bogus.as_str(), &main_tip, &main_tip)
        .expect_err("unregistered path must be rejected for rebase")
        .to_string();
    assert!(
        err_rebase.contains("No worktree is registered"),
        "got: {err_rebase}"
    );

    let err_ff = fast_forward_worktree(repo.path(), bogus.as_str(), &main_tip, &main_tip)
        .expect_err("unregistered path must be rejected for fast-forward")
        .to_string();
    assert!(
        err_ff.contains("No worktree is registered"),
        "got: {err_ff}"
    );
}

#[test]
fn rebase_worktree_pauses_on_conflict_without_affecting_main_worktree() {
    let (repo, linked) = repo_with_feature_worktree("wt-rebase-conflict");
    git_ok_at(&linked.0, &["checkout", "-q", "--detach"]);
    std::fs::write(linked.0.join("file.txt"), "detached edit\n").unwrap();
    git_ok_at(&linked.0, &["add", "file.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "detached conflict"]);
    let detached_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();

    std::fs::write(repo.0.join("file.txt"), "main edit\n").unwrap();
    repo.git_ok(&["add", "file.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main conflict"]);
    let main_tip = rev_parse(&repo, "main");

    let err = rebase_worktree(repo.path(), linked.as_str(), &detached_head, &main_tip)
        .expect_err("conflicting rebase should pause with error")
        .to_string();
    assert!(!err.is_empty());

    let linked_status = operation_status(linked.as_str()).expect("inspect linked status");
    assert_eq!(linked_status.kind, OperationKind::Rebase);
    assert!(!linked_status.conflicts.is_empty());

    let main_status = operation_status(repo.path()).expect("inspect main status");
    assert_eq!(main_status.kind, OperationKind::None);
    assert_eq!(rev_parse(&repo, "HEAD"), main_tip);
}

#[test]
fn rebase_worktree_refuses_dirty_detached_worktree_even_with_autostash_enabled() {
    let (repo, linked) = repo_with_feature_worktree("wt-rebase-autostash");
    repo.git_ok(&["config", "rebase.autoStash", "true"]);
    git_ok_at(&linked.0, &["checkout", "-q", "--detach"]);
    std::fs::write(linked.0.join("detached.txt"), "detached work\n").unwrap();
    git_ok_at(&linked.0, &["add", "detached.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "detached commit"]);
    let detached_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();

    std::fs::write(repo.0.join("main.txt"), "main work\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main commit"]);
    let main_tip = rev_parse(&repo, "main");

    std::fs::write(linked.0.join("file.txt"), "dirty detached edit\n").unwrap();

    let err = rebase_worktree(repo.path(), linked.as_str(), &detached_head, &main_tip)
        .expect_err("dirty detached worktree must refuse even with rebase.autoStash=true")
        .to_string();
    assert!(!err.is_empty());
    let after_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();
    assert_eq!(after_head, detached_head);
    assert_eq!(
        std::fs::read_to_string(linked.0.join("file.txt")).unwrap(),
        "dirty detached edit\n"
    );
}

#[test]
fn fast_forward_worktree_refuses_dirty_detached_worktree_even_with_autostash_enabled() {
    let (repo, linked) = repo_with_feature_worktree("wt-ff-autostash");
    repo.git_ok(&["config", "merge.autoStash", "true"]);
    git_ok_at(&linked.0, &["checkout", "-q", "--detach"]);
    let base_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();

    // Advance main by modifying the same tracked file that is dirty in the detached worktree.
    std::fs::write(repo.0.join("file.txt"), "main forward edit\n").unwrap();
    repo.git_ok(&["add", "file.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "advance main"]);
    let main_tip = rev_parse(&repo, "main");

    std::fs::write(linked.0.join("file.txt"), "dirty conflicting edit\n").unwrap();

    let err = fast_forward_worktree(repo.path(), linked.as_str(), &base_head, &main_tip)
        .expect_err(
            "dirty detached worktree must refuse fast-forward even with merge.autoStash=true",
        );
    assert!(!err.to_string().is_empty());
    let after_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();
    assert_eq!(after_head, base_head);
    assert_eq!(
        std::fs::read_to_string(linked.0.join("file.txt")).unwrap(),
        "dirty conflicting edit\n"
    );
}

#[test]
fn rebase_and_fast_forward_worktree_reject_attached_branch_worktree() {
    let (repo, linked) = repo_with_feature_worktree("wt-attached");
    let feature_tip = rev_parse(&repo, "feature");
    let main_tip = rev_parse(&repo, "main");

    let err_rebase = rebase_worktree(repo.path(), linked.as_str(), &feature_tip, &main_tip)
        .expect_err("attached worktree must be rejected for detached rebase")
        .to_string();
    assert!(
        err_rebase.contains("no longer detached") && err_rebase.contains("Refresh and try again."),
        "got: {err_rebase}"
    );

    let err_ff = fast_forward_worktree(repo.path(), linked.as_str(), &feature_tip, &main_tip)
        .expect_err("attached worktree must be rejected for detached fast-forward")
        .to_string();
    assert!(
        err_ff.contains("no longer detached") && err_ff.contains("Refresh and try again."),
        "got: {err_ff}"
    );
}

#[test]
fn rebase_worktree_rejects_detached_worktree_with_active_operation_as_stale_lease() {
    let (repo, linked) = repo_with_feature_worktree("wt-detached-active-op");
    git_ok_at(&linked.0, &["checkout", "-q", "--detach"]);
    std::fs::write(linked.0.join("file.txt"), "detached version\n").unwrap();
    git_ok_at(&linked.0, &["add", "file.txt"]);
    git_ok_at(&linked.0, &["commit", "-q", "-m", "detached conflict"]);

    std::fs::write(repo.0.join("file.txt"), "main version\n").unwrap();
    repo.git_ok(&["add", "file.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main conflict"]);
    let main_tip = rev_parse(&repo, "main");

    let conflict_out = git_at(&linked.0, &["rebase", &main_tip]);
    assert!(
        !conflict_out.status.success(),
        "rebase should pause on conflict"
    );
    let paused_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();

    let err = rebase_worktree(repo.path(), linked.as_str(), &paused_head, &main_tip)
        .expect_err("active rebase in detached worktree must be rejected")
        .to_string();
    assert!(
        err.contains("already in progress") && err.contains("Refresh and try again."),
        "got: {err}"
    );
}

#[test]
fn rebase_and_fast_forward_worktree_reject_mutable_revision_names() {
    let (repo, linked) = repo_with_feature_worktree("wt-mutable-rev");
    git_ok_at(&linked.0, &["checkout", "-q", "--detach"]);
    let detached_head = String::from_utf8_lossy(&git_at(&linked.0, &["rev-parse", "HEAD"]).stdout)
        .trim()
        .to_string();
    let main_tip = rev_parse(&repo, "main");

    for err in [
        rebase_worktree(repo.path(), linked.as_str(), &detached_head, "main")
            .expect_err("mutable onto revision must be rejected"),
        rebase_worktree(repo.path(), linked.as_str(), "HEAD", &main_tip)
            .expect_err("mutable expected_head_oid must be rejected"),
        fast_forward_worktree(repo.path(), linked.as_str(), &detached_head, "main")
            .expect_err("mutable target revision must be rejected"),
        fast_forward_worktree(repo.path(), linked.as_str(), "HEAD", &main_tip)
            .expect_err("mutable expected_head_oid must be rejected"),
    ]
    .map(String::from)
    {
        assert!(
            err.contains("Expected an exact commit id") && err.contains("Refresh and try again."),
            "got: {err}"
        );
    }
}
