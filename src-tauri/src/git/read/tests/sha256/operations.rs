//! Stash, conflict, and local merge history flows on SHA-256 repositories.

use super::*;
use crate::git::conflicts::{ConflictStage, conflict_file, operation_status};
use crate::git::read::{MAX_MERGE_HISTORY_LIMIT, list_merge_history};
use crate::git::types::{
    CapturedIdentity, ConflictSide, MergeHistoryStepOutcome, MergeHistoryStepRequest,
    MergeStepDirection, MergeStepKind, MergeStepStatus, OperationKind,
};
use crate::git::write::conflict_resolution::{
    accept_conflict_side, continue_operation, resolve_conflict_file,
};
use crate::git::write::history::{merge_into, step_merge_history};
use crate::git::write::stashes::rename::stash_rename;
use crate::git::write::stashes::{stash_expected, stash_list, stash_pop_onto};

fn commit_file(repo: &TempRepo, file: &str, content: &str, message: &str) -> String {
    std::fs::write(repo.path().join(file), content).expect("write file");
    git(repo.path(), &["add", file]);
    git(repo.path(), &["commit", "-qm", message]);
    git(repo.path(), &["rev-parse", "HEAD"])
}

fn read(repo: &TempRepo, file: &str) -> String {
    std::fs::read_to_string(repo.path().join(file)).expect("read file")
}

#[test]
fn sha256_stash_lists_renders_renames_and_pops() {
    let tmp = init_sha256_repo("sha256-stash");
    let path = tmp.path().to_str().expect("path UTF-8");
    let base = commit_file(&tmp, "a.txt", "base\n", "base");

    std::fs::write(tmp.path().join("a.txt"), "edited\n").expect("edit a.txt");
    std::fs::write(tmp.path().join("new.txt"), "untracked\n").expect("write new.txt");
    stash_expected(path, Some("main"), Some(&base)).expect("stash");
    assert_eq!(read(&tmp, "a.txt"), "base\n");
    assert!(!tmp.path().join("new.txt").exists());

    let entries = stash_list(path).expect("stash list").entries;
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].oid.len(), 64);
    assert_eq!(entries[0].base_oid.as_deref(), Some(base.as_str()));

    // The stash inspector unions the worktree and untracked parents.
    let mut files: Vec<String> = commit_files(path, &entries[0].oid)
        .expect("stash files")
        .into_iter()
        .map(|file| file.path)
        .collect();
    files.sort();
    assert_eq!(files, ["a.txt", "new.txt"]);

    // Renaming rewrites the commit and edits the stash reflog in place.
    stash_rename(path, &entries[0].oid, "renamed").expect("rename stash");
    let renamed = stash_list(path).expect("list after rename").entries;
    assert_eq!(renamed.len(), 1, "the old entry must be gone");
    assert_eq!(renamed[0].message, "On main: renamed");
    assert_ne!(renamed[0].oid, entries[0].oid);

    let graph = commit_graph(path, 50).expect("graph with stash");
    let node = graph
        .commits
        .iter()
        .find(|commit| commit.stash.is_some())
        .expect("stash node in graph");
    assert_eq!(node.id, renamed[0].oid);
    assert_eq!(node.parents, std::slice::from_ref(&base));

    stash_pop_onto(path, Some("main"), Some(&base), &renamed[0].oid).expect("pop stash");
    assert_eq!(read(&tmp, "a.txt"), "edited\n");
    assert_eq!(read(&tmp, "new.txt"), "untracked\n");
    assert!(stash_list(path).expect("list after pop").entries.is_empty());
}

#[test]
fn sha256_merge_conflict_is_detected_resolved_and_continued() {
    let tmp = init_sha256_repo("sha256-conflict");
    let path = tmp.path().to_str().expect("path UTF-8");
    for file in ["a.txt", "b.txt"] {
        commit_file(&tmp, file, "base\n", file);
    }
    git(tmp.path(), &["switch", "-qc", "feature"]);
    commit_file(&tmp, "a.txt", "theirs\n", "feature a");
    let theirs = commit_file(&tmp, "b.txt", "theirs\n", "feature b");
    git(tmp.path(), &["switch", "-q", "main"]);
    commit_file(&tmp, "a.txt", "ours\n", "main a");
    let ours = commit_file(&tmp, "b.txt", "ours\n", "main b");

    merge_into(path, "refs/heads/feature", &theirs, Some("main"), &ours)
        .expect_err("both sides changed the same lines");

    let status = operation_status(path).expect("operation status");
    assert_eq!(status.kind, OperationKind::Merge);
    let conflicts: Vec<&str> = status.conflicts.iter().map(|c| c.path.as_str()).collect();
    assert_eq!(conflicts, ["a.txt", "b.txt"]);
    let content = conflict_file(path, "a.txt", ConflictStage::Unmerged)
        .expect("conflict content")
        .content;
    assert!(
        content.contains("<<<<<<<") && content.contains("ours\n") && content.contains("theirs\n"),
        "{content}"
    );

    accept_conflict_side(path, "a.txt", ConflictSide::Theirs).expect("accept theirs");
    resolve_conflict_file(path, "b.txt", "both\n").expect("write resolution");
    let resolved = operation_status(path).expect("status after resolving");
    assert_eq!(resolved.kind, OperationKind::Merge);
    assert!(resolved.conflicts.is_empty());

    continue_operation(
        path,
        OperationKind::Merge,
        None,
        None,
        &CapturedIdentity::NotCaptured,
    )
    .expect("continue merge");
    assert_eq!(
        operation_status(path).expect("status after merge").kind,
        OperationKind::None
    );
    assert_eq!(
        git(tmp.path(), &["log", "-1", "--format=%P"]),
        format!("{ours} {theirs}")
    );
    assert_eq!(read(&tmp, "a.txt"), "theirs\n");
    assert_eq!(read(&tmp, "b.txt"), "both\n");
}

#[test]
fn sha256_merge_history_lists_and_steps_back_and_forward() {
    let tmp = init_sha256_repo("sha256-merge-history");
    let path = tmp.path().to_str().expect("path UTF-8");
    let base = commit_file(&tmp, "a.txt", "base\n", "base");
    git(tmp.path(), &["switch", "-qc", "feature"]);
    let feature = commit_file(&tmp, "b.txt", "feature\n", "feature");
    git(tmp.path(), &["switch", "-q", "main"]);
    merge_into(path, "refs/heads/feature", &feature, Some("main"), &base).expect("merge");
    let merged = git(tmp.path(), &["rev-parse", "HEAD"]);

    let history = list_merge_history(path, MAX_MERGE_HISTORY_LIMIT).expect("merge history");
    // The branch's first reflog entry has an all-zero old id, which is no step.
    assert_eq!(history.steps.len(), 1);
    let entry = &history.steps[0];
    assert_eq!(entry.before_oid, base);
    assert_eq!(entry.after_oid, merged);
    assert_eq!(entry.source, "feature");
    assert_eq!(entry.kind, MergeStepKind::MergeCommit);
    assert_eq!(entry.status, MergeStepStatus::Active);
    assert_eq!(history.back_index, Some(0));

    let step = |from: &str, to: &str, direction| {
        let outcome = step_merge_history(
            path,
            &MergeHistoryStepRequest {
                expected_branch: "main".to_string(),
                expected_head_oid: from.to_string(),
                target_oid: to.to_string(),
                direction,
                confirmed_state: None,
            },
        )
        .expect("merge step");
        assert!(matches!(outcome, MergeHistoryStepOutcome::Applied { .. }));
        assert_eq!(git(tmp.path(), &["rev-parse", "main"]), to);
    };

    step(&merged, &base, MergeStepDirection::Back);
    assert!(!tmp.path().join("b.txt").exists());
    let undone = list_merge_history(path, MAX_MERGE_HISTORY_LIMIT).expect("history after back");
    assert_eq!(undone.steps[0].status, MergeStepStatus::Undone);
    assert_eq!(undone.forward_index, Some(0));

    step(&base, &merged, MergeStepDirection::Forward);
    assert_eq!(read(&tmp, "b.txt"), "feature\n");
}
