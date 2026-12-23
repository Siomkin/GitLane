//! Unit tests for `git::read::list_merge_history`.

use super::super::merge_history::{MAX_MERGE_HISTORY_LIMIT, list_merge_history};
use super::support::{TempRepo, commit};
use crate::git::types::{MergeStepKind, MergeStepStatus};
use git2::{Oid, Repository, Signature};

fn commit_detached(repo: &Repository, message: &str, parents: &[Oid]) -> Oid {
    let blob = repo.blob(message.as_bytes()).unwrap();
    let mut builder = repo.treebuilder(None).unwrap();
    builder
        .insert(format!("{message}.txt"), blob, 0o100644)
        .unwrap();
    let tree_id = builder.write().unwrap();
    let tree = repo.find_tree(tree_id).unwrap();
    let sig = Signature::now("GitLane", "gitlane@example.test").unwrap();
    let parent_commits = parents
        .iter()
        .map(|oid| repo.find_commit(*oid).unwrap())
        .collect::<Vec<_>>();
    let parent_refs = parent_commits.iter().collect::<Vec<_>>();
    repo.commit(None, &sig, &sig, message, &tree, &parent_refs)
        .unwrap()
}

fn append_reflog(repo: &Repository, ref_name: &str, _old_oid: Oid, new_oid: Oid, message: &str) {
    repo.reference(ref_name, new_oid, true, message).unwrap();
}

fn init_main_repo(tag: &str) -> (TempRepo, Repository, Oid) {
    let tmp = TempRepo::new(tag);
    let repo = Repository::init(tmp.path()).unwrap();
    let c0 = commit(&repo, "refs/heads/main", "c0", &[]);
    repo.set_head("refs/heads/main").unwrap();
    (tmp, repo, c0)
}

#[test]
fn unborn_and_detached_head_return_empty_history() {
    let unborn = TempRepo::new("mh-unborn");
    Repository::init(unborn.path()).unwrap();
    let history = list_merge_history(unborn.path().to_str().unwrap(), 20).unwrap();
    assert_eq!(history.branch, None);
    assert_eq!(history.head_oid, None);
    assert!(history.steps.is_empty());
    assert_eq!(history.back_index, None);
    assert_eq!(history.forward_index, None);

    let (detached, repo, c0) = init_main_repo("mh-detached");
    repo.set_head_detached(c0).unwrap();
    let history = list_merge_history(detached.path().to_str().unwrap(), 20).unwrap();
    assert_eq!(history.branch, None);
    assert_eq!(history.head_oid.as_deref(), Some(c0.to_string().as_str()));
    assert!(history.steps.is_empty());
}

#[test]
fn recognizes_merge_commit_fast_forward_and_commit_merge_while_excluding_pull() {
    let (tmp, repo, c0) = init_main_repo("mh-kinds");
    let f1 = commit(&repo, "refs/heads/feat-a", "f1", &[c0]);
    let m1 = commit_detached(&repo, "m1", &[c0, f1]);
    append_reflog(
        &repo,
        "refs/heads/main",
        c0,
        m1,
        "merge feat-a: Merge made by the 'ort' strategy.",
    );

    let ff = commit_detached(&repo, "ff", &[m1]);
    append_reflog(
        &repo,
        "refs/heads/main",
        m1,
        ff,
        "merge feat-b: Fast-forward",
    );

    // Pull fast-forward must be excluded.
    let pulled = commit_detached(&repo, "pulled", &[ff]);
    append_reflog(
        &repo,
        "refs/heads/main",
        ff,
        pulled,
        "pull refs/heads/main: Fast-forward",
    );

    // Resolved conflicted merge committed via `git commit`.
    let f3 = commit(&repo, "refs/heads/feat-c", "f3", &[pulled]);
    let m3 = commit_detached(&repo, "m3", &[pulled, f3]);
    append_reflog(
        &repo,
        "refs/heads/main",
        pulled,
        m3,
        "commit (merge): Merge branch 'feat-c' into main",
    );

    let history = list_merge_history(tmp.path().to_str().unwrap(), 10).unwrap();
    assert_eq!(history.branch.as_deref(), Some("main"));
    assert_eq!(history.steps.len(), 3);
    assert_eq!(history.steps[0].source, "feat-c");
    assert_eq!(history.steps[0].kind, MergeStepKind::MergeCommit);
    assert_eq!(history.steps[1].source, "feat-b");
    assert_eq!(history.steps[1].kind, MergeStepKind::FastForward);
    assert_eq!(history.steps[2].source, "feat-a");
    assert_eq!(history.steps[2].kind, MergeStepKind::MergeCommit);
    assert_eq!(history.back_index, Some(0));
    assert!(!history.back_requires_confirm);
    assert_eq!(history.forward_index, None);
}

#[test]
fn cursor_tracks_consecutive_merges_back_forward_and_new_commit_after_merge() {
    let (tmp, repo, c0) = init_main_repo("mh-cursor");
    let fa = commit(&repo, "refs/heads/fa", "fa", &[c0]);
    let m1 = commit_detached(&repo, "m1", &[c0, fa]);
    append_reflog(
        &repo,
        "refs/heads/main",
        c0,
        m1,
        "merge fa: Merge made by the 'ort' strategy.",
    );

    let fb = commit(&repo, "refs/heads/fb", "fb", &[m1]);
    let m2 = commit_detached(&repo, "m2", &[m1, fb]);
    append_reflog(
        &repo,
        "refs/heads/main",
        m1,
        m2,
        "merge fb: Merge made by the 'ort' strategy.",
    );

    // Add commit on top of m2 -> Back requires confirm.
    let c_after = commit_detached(&repo, "after", &[m2]);
    append_reflog(&repo, "refs/heads/main", m2, c_after, "commit: after");

    let history = list_merge_history(tmp.path().to_str().unwrap(), 10).unwrap();
    assert_eq!(history.back_index, Some(0));
    assert!(history.back_requires_confirm);
    assert_eq!(history.forward_index, None);

    // Simulate stepping Back to m1: m2 becomes undone & Forward target; m1 is Back target.
    repo.reference("refs/heads/main", m1, true, "reset: moving to m1")
        .unwrap();
    let history = list_merge_history(tmp.path().to_str().unwrap(), 10).unwrap();
    assert_eq!(history.steps[0].status, MergeStepStatus::Undone);
    assert_eq!(history.steps[1].status, MergeStepStatus::Active);
    assert_eq!(history.forward_index, Some(0));
    assert_eq!(history.back_index, Some(1));
    assert!(!history.back_requires_confirm);

    // Simulate stepping Back to c0: m1 becomes Forward target (newest with before == c0).
    repo.reference("refs/heads/main", c0, true, "reset: moving to c0")
        .unwrap();
    let history = list_merge_history(tmp.path().to_str().unwrap(), 10).unwrap();
    assert_eq!(history.forward_index, Some(1));
    assert_eq!(history.back_index, None);
}

#[test]
fn detects_gc_missing_after_commit_and_sets_forward_blocked_by_gc() {
    let (tmp, repo, _c0) = init_main_repo("mh-gc");
    let ghost = Oid::from_str("deadbeefdeadbeefdeadbeefdeadbeefdeadbeef").unwrap();
    let mut reflog = repo.reflog("refs/heads/main").unwrap();
    let sig = Signature::now("GitLane", "gitlane@example.test").unwrap();
    reflog
        .append(
            ghost,
            &sig,
            Some("merge gone: Merge made by the 'ort' strategy."),
        )
        .unwrap();
    reflog.write().unwrap();

    let history = list_merge_history(tmp.path().to_str().unwrap(), 10).unwrap();
    assert_eq!(history.steps.len(), 1);
    assert!(history.steps[0].before_available);
    assert!(!history.steps[0].after_available);
    assert_eq!(history.forward_index, None);
    assert!(history.forward_blocked_by_gc);
}

#[test]
fn localized_merge_suffix_falls_back_to_parent_count_and_limit_truncates() {
    let (tmp, repo, c0) = init_main_repo("mh-localized-trunc");
    let fa = commit(&repo, "refs/heads/fa", "fa", &[c0]);
    let m1 = commit_detached(&repo, "m1", &[c0, fa]);
    append_reflog(
        &repo,
        "refs/heads/main",
        c0,
        m1,
        "merge fa: Fusion faite par la stratégie 'ort'.",
    );

    let ff = commit_detached(&repo, "ff", &[m1]);
    append_reflog(&repo, "refs/heads/main", m1, ff, "merge fb: Avance rapide");

    let limited = list_merge_history(tmp.path().to_str().unwrap(), 1).unwrap();
    assert_eq!(limited.steps.len(), 1);
    assert!(limited.truncated);
    assert_eq!(limited.steps[0].kind, MergeStepKind::FastForward);

    let full =
        list_merge_history(tmp.path().to_str().unwrap(), MAX_MERGE_HISTORY_LIMIT + 50).unwrap();
    assert_eq!(full.steps.len(), 2);
    assert!(!full.truncated);
    assert_eq!(full.steps[1].kind, MergeStepKind::MergeCommit);
}

#[test]
fn missing_reflog_returns_empty_while_unreadable_reflog_propagates_error() {
    let (tmp, repo, _c0) = init_main_repo("mh-reflog-errors");
    let reflog_path = repo.path().join("logs/refs/heads/main");
    if reflog_path.exists() {
        std::fs::remove_file(&reflog_path).unwrap();
    }

    let empty = list_merge_history(tmp.path().to_str().unwrap(), 10)
        .expect("missing reflog should return empty history");
    assert!(empty.steps.is_empty());

    // libgit2's `repo.reflog` may return an empty reflog or materialize an
    // empty file when missing; ensure the path is clear before placing a
    // directory there to force a non-NotFound I/O error.
    if reflog_path.is_file() {
        std::fs::remove_file(&reflog_path).unwrap();
    }
    std::fs::create_dir_all(&reflog_path).unwrap();
    let err = list_merge_history(tmp.path().to_str().unwrap(), 10)
        .expect_err("unreadable reflog must propagate error");
    assert_ne!(err.code(), git2::ErrorCode::NotFound);
}

#[test]
fn back_targets_the_step_at_head_over_a_newer_entry_for_an_older_merge() {
    let (tmp, repo, a) = init_main_repo("mh-back-at-head");
    let b = commit_detached(&repo, "b", &[a]);
    let c = commit_detached(&repo, "c", &[b]);
    for (oid, message) in [
        (b, "merge f1: Fast-forward"),
        (c, "merge f2: Fast-forward"),
        (b, "reset: moving to b"),
        (a, "reset: moving to a"),
        // f1 merged again by hand, then f2 redone, which logs only a reset.
        (b, "merge f1: Fast-forward"),
        (c, "reset: moving to c"),
    ] {
        repo.reference("refs/heads/main", oid, true, message)
            .unwrap();
    }

    let history = list_merge_history(tmp.path().to_str().unwrap(), 10).unwrap();
    let back = &history.steps[history.back_index.unwrap()];
    assert_eq!(back.after_oid, c.to_string());
    assert_eq!(back.before_oid, b.to_string());
    assert!(!history.back_requires_confirm);
}

#[test]
fn undone_step_with_unrelated_history_does_not_hide_active_steps() {
    let (tmp, repo, c0) = init_main_repo("mh-unrelated");
    let m1 = commit_detached(&repo, "m1", &[c0]);
    let orphan = commit_detached(&repo, "orphan", &[]);
    let orphan_merge = commit_detached(&repo, "orphan-merge", &[orphan]);
    let tip = commit_detached(&repo, "tip", &[m1]);
    for (oid, message) in [
        (m1, "merge f1: Fast-forward"),
        (orphan, "reset: moving to orphan"),
        (orphan_merge, "merge f2: Fast-forward"),
        (tip, "reset: moving to tip"),
    ] {
        repo.reference("refs/heads/main", oid, true, message)
            .unwrap();
    }

    let history = list_merge_history(tmp.path().to_str().unwrap(), 10).unwrap();
    let statuses: Vec<_> = history.steps.iter().map(|step| step.status).collect();
    assert_eq!(statuses, [MergeStepStatus::Undone, MergeStepStatus::Active]);
    assert_eq!(history.back_index, Some(1));
}
