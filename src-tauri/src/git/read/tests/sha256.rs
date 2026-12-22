//! End-to-end backend tests for Git repositories initialized with
//! `--object-format=sha256` (issue #795).
//!
//! Exercises the main libgit2 reads and the format-sensitive OID parses/hashes
//! across `git::read`, `git::graph`, `git::status`, and `git::write` against a
//! real SHA-256 repository created by the `git` CLI. Stashes, conflicts, and
//! merge history live in [`operations`].

mod operations;

use std::process::Command;

use crate::git::read::{
    branches, can_fast_forward, commit_graph, open, parse_oid, probe_dropped_paths, range_commits,
    search_history, summary_classified,
};
use crate::git::status::{
    DiffLayout, DiffLimit, IndexSide, commit_file_diff, commit_file_text, commit_files, file_blame,
    file_diff, file_history, list_commit_files, read_binary_blob, selection_diff,
    selection_diff_file, working_changes,
};
use crate::git::types::{
    DiffWhitespace, DroppedPathKind, HistorySearchQuery, ResetMode, ResetToRequest,
};
use crate::git::write::discard_all::{discard_all, preview_discard_all};
use crate::git::write::recovery::preview_reset;
use crate::git::write::reset::reset_to;
use crate::git::write::restore_path::{
    commit_path_is_restorable, restore_path_from_commit, worktree_differs_from_commit,
};

use super::support::TempRepo;

fn git(dir: &std::path::Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .output()
        .expect("git launches in sha256 tests");
    assert!(
        out.status.success(),
        "git {args:?} failed: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

fn init_sha256_repo(tag: &str) -> TempRepo {
    let tmp = TempRepo::new(tag);
    git(
        tmp.path(),
        &["init", "-q", "--object-format=sha256", "-b", "main"],
    );
    git(tmp.path(), &["config", "user.email", "alice@example.com"]);
    git(tmp.path(), &["config", "user.name", "Alice"]);
    git(tmp.path(), &["config", "commit.gpgsign", "false"]);
    git(tmp.path(), &["config", "core.autocrlf", "false"]);
    tmp
}

#[test]
fn sha256_repo_reads_graph_status_diffs_and_history() {
    let tmp = init_sha256_repo("sha256-reads");
    let path = tmp.path().to_str().expect("temp path is UTF-8");

    // Unborn SHA-256 repository opens cleanly.
    let unborn = summary_classified(path).expect("open unborn sha256 repo");
    assert!(unborn.unborn, "fresh sha256 repo must report unborn");
    assert_eq!(unborn.head_branch.as_deref(), Some("main"));
    assert_eq!(unborn.head_oid, None);

    // Drop probe recognizes the repo root and a subdirectory.
    let subdir = tmp.path().join("nested");
    std::fs::create_dir_all(&subdir).expect("create subdir");
    let probes = probe_dropped_paths(&[
        path.to_string(),
        subdir.to_str().expect("subdir UTF-8").to_string(),
    ]);
    assert_eq!(probes[0].kind, DroppedPathKind::Repository);
    assert_eq!(probes[1].kind, DroppedPathKind::Repository);

    // First commit (text + binary blob).
    std::fs::write(tmp.path().join("hello.txt"), "line 1\nline 2\n").expect("write hello.txt");
    std::fs::write(tmp.path().join("bin.dat"), [0u8, 1, 2, 3, 255]).expect("write bin.dat");
    git(tmp.path(), &["add", "."]);
    git(tmp.path(), &["commit", "-qm", "initial sha256 commit"]);
    let first_oid = git(tmp.path(), &["rev-parse", "HEAD"]);
    assert_eq!(first_oid.len(), 64, "SHA-256 oid must be 64 hex chars");

    // Second commit modifying hello.txt.
    std::fs::write(
        tmp.path().join("hello.txt"),
        "line 1\nline 2 updated\nline 3\n",
    )
    .expect("update hello.txt");
    git(tmp.path(), &["add", "hello.txt"]);
    git(tmp.path(), &["commit", "-qm", "second sha256 commit"]);
    let second_oid = git(tmp.path(), &["rev-parse", "HEAD"]);
    assert_eq!(
        second_oid.len(),
        64,
        "second SHA-256 oid must be 64 hex chars"
    );

    // Summary + parse_oid.
    let summary = summary_classified(path).expect("open committed sha256 repo");
    assert!(!summary.unborn, "committed repo is not unborn");
    assert_eq!(summary.head_oid.as_deref(), Some(second_oid.as_str()));
    let repo = open(path).expect("open sha256 repo handle");
    assert_eq!(repo.object_format(), git2::ObjectFormat::Sha256);
    assert_eq!(
        parse_oid(&repo, &second_oid)
            .expect("parse sha256 oid")
            .to_string(),
        second_oid
    );

    // Commit graph, branches, fast-forward check, range, and search.
    let graph = commit_graph(path, 50).expect("build sha256 commit graph");
    assert_eq!(graph.commits.len(), 2, "expected 2 commits in graph");
    assert_eq!(graph.head.as_deref(), Some(second_oid.as_str()));
    assert_eq!(graph.commits[0].id, second_oid);
    assert_eq!(graph.commits[0].parents, vec![first_oid.clone()]);

    let branch_list = branches(path).expect("list sha256 branches");
    assert!(
        branch_list
            .iter()
            .any(|b| b.name == "main" && b.target.as_deref() == Some(second_oid.as_str())),
        "main branch should carry 64-char oid"
    );
    assert!(
        can_fast_forward(path, &second_oid, &first_oid).expect("can_fast_forward"),
        "fast-forwarding first to descendant second should be true"
    );
    assert!(
        !can_fast_forward(path, &first_oid, &second_oid).expect("can_fast_forward reverse"),
        "fast-forwarding second back to ancestor first should be false"
    );
    let range = range_commits(path, &first_oid, &second_oid).expect("range_commits");
    assert_eq!(range.commits.len(), 1);
    assert_eq!(range.commits[0].id, second_oid);

    let search = search_history(
        path,
        HistorySearchQuery {
            message_pattern: Some("second sha256".to_string()),
            author: None,
            path: None,
            revision: None,
            changed_pattern: None,
            occurrence_text: None,
            since_timestamp: None,
            until_timestamp: None,
            limit: None,
        },
    )
    .expect("search_history on sha256 repo");
    assert_eq!(search.results.len(), 1);
    assert_eq!(search.results[0].id, second_oid);

    // Commit file list, commit diff, line-count population, tree listing, and blob reads.
    let files = commit_files(path, &second_oid).expect("commit_files on sha256 commit");
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].path, "hello.txt");

    let diff = commit_file_diff(
        path,
        &second_oid,
        "hello.txt",
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .expect("commit_file_diff on sha256 commit");
    assert_eq!(diff.new_line_count, Some(3), "blob line count populated");
    assert_eq!(
        diff.new_oid.as_deref().map(str::len),
        Some(64),
        "diff new_oid should be a 64-char SHA-256 blob oid"
    );

    let commit_tree_files = list_commit_files(path, &first_oid).expect("list_commit_files");
    assert!(
        commit_tree_files.paths.iter().any(|f| f == "bin.dat"),
        "bin.dat should appear in first commit tree"
    );
    let file_text = commit_file_text(path, &second_oid, "hello.txt")
        .expect("commit_file_text on sha256 commit");
    assert_eq!(
        file_text.text.as_deref(),
        Some("line 1\nline 2 updated\nline 3\n")
    );

    let bin_diff = commit_file_diff(
        path,
        &first_oid,
        "bin.dat",
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .expect("commit_file_diff for binary file");
    let bin_oid = bin_diff.new_oid.as_deref().expect("binary blob oid");
    assert_eq!(bin_oid.len(), 64);
    let blob = read_binary_blob(path, Some(bin_oid), None, None).expect("read_binary_blob");
    assert_eq!(blob.size, 5);
    assert!(blob.base64.is_some(), "small binary blob should decode");

    // Multi-commit selection ordering + union diff.
    let selected = selection_diff(path, &[second_oid.clone(), first_oid.clone()])
        .expect("selection_diff on sha256 commits");
    assert!(
        selected.iter().any(|f| f.path == "hello.txt"),
        "selection_diff should include hello.txt"
    );
    let selected_file = selection_diff_file(
        path,
        &[second_oid.clone(), first_oid],
        "hello.txt",
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .expect("selection_diff_file on sha256 commits");
    assert_eq!(selected_file.path, "hello.txt");

    // File history and blame.
    let history = file_history(path, "hello.txt", None, None).expect("file_history");
    assert_eq!(history.entries.len(), 2);
    assert_eq!(history.entries[0].oid, second_oid);
    let blame = file_blame(path, "hello.txt", Some(second_oid.clone()), None).expect("file_blame");
    assert_eq!(blame.lines.len(), 3);
    assert_eq!(blame.lines[1].oid, second_oid);

    // Working changes + unstaged diff.
    std::fs::write(
        tmp.path().join("hello.txt"),
        "line 1\nline 2 dirty\nline 3\n",
    )
    .expect("dirty hello.txt");
    let changes = working_changes(path).expect("working_changes");
    assert_eq!(changes.unstaged.len(), 1);
    let wd_diff = file_diff(
        path,
        "hello.txt",
        IndexSide::Unstaged,
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .expect("file_diff on sha256 worktree");
    assert_eq!(wd_diff.add, 1);
    assert_eq!(wd_diff.del, 1);
}

#[test]
fn sha256_detached_linked_worktree_head_is_seeded_in_graph() {
    let tmp = init_sha256_repo("sha256-wt-main");
    let main_path = tmp.path().to_str().expect("main path UTF-8");
    std::fs::write(tmp.path().join("a.txt"), "base\n").expect("write a.txt");
    git(tmp.path(), &["add", "."]);
    git(tmp.path(), &["commit", "-qm", "base"]);

    let wt_parent = TempRepo::new("sha256-wt-linked");
    let wt_dir = wt_parent.path().join("wt");
    git(
        tmp.path(),
        &[
            "worktree",
            "add",
            "--detach",
            wt_dir.to_str().expect("wt path UTF-8"),
            "HEAD",
        ],
    );
    std::fs::write(wt_dir.join("a.txt"), "detached worktree commit\n").expect("write wt a.txt");
    git(&wt_dir, &["add", "."]);
    git(&wt_dir, &["commit", "-qm", "detached sha256 worktree"]);
    let detached_oid = git(&wt_dir, &["rev-parse", "HEAD"]);
    assert_eq!(detached_oid.len(), 64);

    let graph = commit_graph(main_path, 50).expect("commit_graph with detached sha256 worktree");

    assert!(
        graph.commits.iter().any(|c| c.id == detached_oid),
        "detached linked worktree commit must be seeded into the SHA-256 graph"
    );
}

#[test]
fn sha256_restore_discard_all_and_hard_reset_leases_work() {
    let tmp = init_sha256_repo("sha256-writes");
    let path = tmp.path().to_str().expect("path UTF-8");

    std::fs::write(tmp.path().join("note.txt"), "v1\n").expect("write v1");
    #[cfg(unix)]
    std::os::unix::fs::symlink("note.txt", tmp.path().join("link.txt")).expect("create symlink");
    git(tmp.path(), &["add", "."]);
    git(tmp.path(), &["commit", "-qm", "v1"]);
    let first_oid = git(tmp.path(), &["rev-parse", "HEAD"]);

    std::fs::write(tmp.path().join("note.txt"), "v2\n").expect("write v2");
    git(tmp.path(), &["add", "."]);
    git(tmp.path(), &["commit", "-qm", "v2"]);
    let second_oid = git(tmp.path(), &["rev-parse", "HEAD"]);

    // restore_path: regular file + symlink OID hashing against SHA-256 blobs.
    assert!(
        commit_path_is_restorable(path, &first_oid, "note.txt"),
        "note.txt should be restorable at v1"
    );
    assert!(
        worktree_differs_from_commit(path, &first_oid, "note.txt").expect("differs from v1"),
        "v2 worktree should differ from v1 blob"
    );
    assert!(
        !worktree_differs_from_commit(path, &second_oid, "note.txt").expect("matches v2"),
        "v2 worktree should match v2 blob"
    );
    #[cfg(unix)]
    assert!(
        !worktree_differs_from_commit(path, &first_oid, "link.txt").expect("symlink matches v1"),
        "unchanged symlink should hash identically under SHA-256"
    );

    restore_path_from_commit(path, &first_oid, "note.txt").expect("restore note.txt from v1");
    assert_eq!(
        std::fs::read_to_string(tmp.path().join("note.txt")).expect("read restored note.txt"),
        "v1\n"
    );

    // discard_all lease capture + execute on SHA-256 repo.
    let discard_preview = preview_discard_all(path).expect("preview_discard_all on sha256");
    assert_eq!(
        discard_preview.expected_head_oid.as_deref(),
        Some(second_oid.as_str())
    );
    discard_all(
        path,
        &discard_preview.expected_state,
        discard_preview.expected_head_branch.as_deref(),
        discard_preview.expected_head_oid.as_deref(),
    )
    .expect("discard_all on sha256 repo");
    assert_eq!(
        std::fs::read_to_string(tmp.path().join("note.txt")).expect("read discarded note.txt"),
        "v2\n"
    );

    // Hard reset lease capture + execute on SHA-256 repo.
    let reset_preview =
        preview_reset(path, &first_oid, ResetMode::Hard, "main").expect("preview_reset on sha256");
    assert_eq!(reset_preview.target_oid, first_oid);
    reset_to(
        path,
        &ResetToRequest {
            target_oid: reset_preview.target_oid.clone(),
            mode: ResetMode::Hard,
            source: Some("main".to_string()),
            expected_source_oid: Some(second_oid),
            expected_state: reset_preview.expected_state,
            expected_head_branch: reset_preview.expected_head_branch,
            expected_head_oid: reset_preview.expected_head_oid,
        },
    )
    .expect("hard reset on sha256 repo");
    assert_eq!(git(tmp.path(), &["rev-parse", "HEAD"]), first_oid);
}
