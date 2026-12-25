//! Whitespace-ignoring diff tests across all single-file diff reads and
//! `working_file_differences`, plus serde round-trip and flag mapping checks.

use super::super::diff::literal_file_options;
use super::support::*;
use crate::git::types::FileDiff;

fn changed_contents(diff: &FileDiff) -> Vec<(&str, &str)> {
    diff.hunks
        .iter()
        .flat_map(|h| &h.lines)
        .filter(|l| l.kind != "ctx")
        .map(|l| (l.kind.as_str(), l.content.as_str()))
        .collect()
}

#[test]
fn diff_whitespace_serde_round_trip_and_default() {
    assert_eq!(DiffWhitespace::default(), DiffWhitespace::None);

    let cases = [
        (DiffWhitespace::None, "\"none\""),
        (DiffWhitespace::Eol, "\"eol\""),
        (DiffWhitespace::Change, "\"change\""),
        (DiffWhitespace::All, "\"all\""),
    ];
    for (variant, expected_json) in cases {
        let json = serde_json::to_string(&variant).unwrap();
        assert_eq!(json, expected_json, "serialize {variant:?}");
        let parsed: DiffWhitespace = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, variant, "deserialize {expected_json}");
    }

    assert!(serde_json::from_str::<DiffWhitespace>("\"bogus\"").is_err());
}

#[test]
fn literal_file_options_maps_whitespace_modes_progressively() {
    let dir = git_init("ws-opts-mapping");
    let repo = Repository::open(&dir).unwrap();
    let base = "trailing\n  indent\na+b\nkeep\n";
    // Line 1: trailing spaces only (ignored by Eol, Change, All)
    // Line 2: indentation amount change (ignored by Change, All; kept by Eol)
    // Line 3: new whitespace introduced where none existed (ignored only by All)
    let next = "trailing   \n    indent\na + b\nkeep\n";
    let base_oid = commit(&repo, &dir, "f.txt", base);
    let next_oid = commit(&repo, &dir, "f.txt", next);
    let base_tree = repo.find_commit(base_oid).unwrap().tree().unwrap();
    let next_tree = repo.find_commit(next_oid).unwrap().tree().unwrap();

    let count_adds = |mode: DiffWhitespace| {
        let mut opts = literal_file_options("f.txt", mode, 3).unwrap();
        let diff = repo
            .diff_tree_to_tree(Some(&base_tree), Some(&next_tree), Some(&mut opts))
            .unwrap();
        diff.stats().unwrap().insertions()
    };

    assert_eq!(count_adds(DiffWhitespace::None), 3);
    assert_eq!(count_adds(DiffWhitespace::Eol), 2);
    assert_eq!(count_adds(DiffWhitespace::Change), 1);
    assert_eq!(count_adds(DiffWhitespace::All), 0);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn single_file_diffs_respect_whitespace_modes_while_file_lists_stay_unfiltered() {
    let dir = git_init("ws-single-file-diffs");
    let repo = Repository::open(&dir).unwrap();
    let base_text = "alpha\n  beta\ncode()\n";
    // Whitespace-only file plus mixed file (trailing space + indent + code edit).
    let ws_only_base = "  one\n  two\n";
    let ws_only_next = "    one  \n    two\n";
    let mixed_next = "alpha   \n    beta\ncode_v2()\n";

    fs::write(dir.join("ws.txt"), ws_only_base).unwrap();
    fs::write(dir.join("mixed.txt"), base_text).unwrap();
    git_ok(&dir, &["add", "ws.txt", "mixed.txt"]);
    git_ok(&dir, &["commit", "-q", "-m", "base"]);
    let base_oid = git_stdout(&dir, &["rev-parse", "HEAD"]);

    fs::write(dir.join("ws.txt"), ws_only_next).unwrap();
    fs::write(dir.join("mixed.txt"), mixed_next).unwrap();
    git_ok(&dir, &["add", "ws.txt", "mixed.txt"]);
    git_ok(&dir, &["commit", "-q", "-m", "ws and code"]);
    let head_oid = git_stdout(&dir, &["rev-parse", "HEAD"]);

    // Also modify in working tree to exercise `file_diff` (unstaged) and `working_changes`.
    fs::write(dir.join("ws.txt"), "      one   \n      two\n").unwrap();
    fs::write(dir.join("mixed.txt"), "alpha\n      beta\ncode_v3()\n").unwrap();

    let path = dir.to_str().unwrap();

    // File lists stay unfiltered: ws.txt remains listed everywhere.
    assert!(
        commit_files(path, &head_oid)
            .unwrap()
            .iter()
            .any(|f| f.path == "ws.txt")
    );
    assert!(
        diff_range(path, &base_oid, &head_oid)
            .unwrap()
            .iter()
            .any(|f| f.path == "ws.txt")
    );
    assert!(
        compare_refs(path, &base_oid, Some(&head_oid))
            .unwrap()
            .files
            .iter()
            .any(|f| f.path == "ws.txt")
    );
    assert!(
        selection_diff(path, std::slice::from_ref(&head_oid))
            .unwrap()
            .iter()
            .any(|f| f.path == "ws.txt")
    );
    assert!(
        working_changes(path)
            .unwrap()
            .unstaged
            .iter()
            .any(|f| f.path == "ws.txt")
    );

    // Whitespace-only file has hunks under None, empty hunks under All across all diff endpoints.
    for diff in [
        commit_file_diff(
            path,
            &head_oid,
            "ws.txt",
            DiffLimit::Capped,
            DiffWhitespace::All,
            DiffLayout::Hunks,
        )
        .unwrap(),
        diff_range_file(
            path,
            &base_oid,
            &head_oid,
            "ws.txt",
            DiffLimit::Capped,
            DiffWhitespace::All,
            DiffLayout::Hunks,
        )
        .unwrap(),
        compare_file_diff(
            path,
            &base_oid,
            Some(&head_oid),
            "ws.txt",
            DiffLimit::Capped,
            DiffWhitespace::All,
            DiffLayout::Hunks,
        )
        .unwrap(),
        selection_diff_file(
            path,
            std::slice::from_ref(&head_oid),
            "ws.txt",
            DiffLimit::Capped,
            DiffWhitespace::All,
            DiffLayout::Hunks,
        )
        .unwrap(),
        file_diff(
            path,
            "ws.txt",
            IndexSide::Unstaged,
            DiffLimit::Capped,
            DiffWhitespace::All,
            DiffLayout::Hunks,
        )
        .unwrap(),
    ] {
        assert!(diff.hunks.is_empty(), "expected no hunks for {diff:?}");
        assert!(
            diff.whitespace_only,
            "expected whitespace_only for {diff:?}"
        );
        assert_eq!((diff.add, diff.del), (0, 0));
    }

    // Mixed file: Eol hides line 1 (trailing space) but keeps line 2 (indent) & line 3 (code);
    // Change hides lines 1 & 2 and keeps only line 3 (code).
    let eol = commit_file_diff(
        path,
        &head_oid,
        "mixed.txt",
        DiffLimit::Capped,
        DiffWhitespace::Eol,
        DiffLayout::Hunks,
    )
    .unwrap();
    assert_eq!(
        changed_contents(&eol),
        vec![
            ("del", "  beta"),
            ("del", "code()"),
            ("add", "    beta"),
            ("add", "code_v2()"),
        ]
    );

    let change = commit_file_diff(
        path,
        &head_oid,
        "mixed.txt",
        DiffLimit::Capped,
        DiffWhitespace::Change,
        DiffLayout::Hunks,
    )
    .unwrap();
    assert_eq!(
        changed_contents(&change),
        vec![("del", "code()"), ("add", "code_v2()")]
    );

    let wt_change = file_diff(
        path,
        "mixed.txt",
        IndexSide::Unstaged,
        DiffLimit::Capped,
        DiffWhitespace::Change,
        DiffLayout::Hunks,
    )
    .unwrap();
    assert_eq!(
        changed_contents(&wt_change),
        vec![("del", "code_v2()"), ("add", "code_v3()")]
    );

    drop(repo);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn gapped_selection_composed_diff_applies_whitespace_filter() {
    let dir = git_init("ws-selection-composed");
    let repo = Repository::open(&dir).unwrap();
    commit(&repo, &dir, "f.txt", "  1\n2\n3\n4\n5\n");
    let a = commit(&repo, &dir, "f.txt", "    1\n2\n3\n4\n5\n").to_string(); // indent-only
    commit(&repo, &dir, "f.txt", "    1\n2\nB\n4\n5\n"); // unselected gap edit
    let c = commit(&repo, &dir, "f.txt", "    1\n2\nB\n4\nC\n").to_string(); // code edit
    let path = dir.to_str().unwrap();

    let raw = selection_diff_file(
        path,
        &[a.clone(), c.clone()],
        "f.txt",
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .unwrap();
    assert_eq!(raw.add, 2);

    let filtered = selection_diff_file(
        path,
        &[a, c],
        "f.txt",
        DiffLimit::Capped,
        DiffWhitespace::Change,
        DiffLayout::Hunks,
    )
    .unwrap();
    assert_eq!(
        changed_contents(&filtered),
        vec![("del", "5"), ("add", "C")]
    );

    drop(repo);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn working_file_differences_filters_hunks_and_clears_stageable_differences() {
    let dir = git_init("ws-differences");
    fs::write(
        dir.join("file.txt"),
        "  l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8\nl9\nl10\nl11\nl12\n",
    )
    .unwrap();
    git_ok(&dir, &["add", "file.txt"]);
    git_ok(&dir, &["commit", "-q", "-m", "initial"]);

    // Line 1: indentation-only change. Line 12: code change (far enough apart for 2 hunks).
    fs::write(
        dir.join("file.txt"),
        "    l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8\nl9\nl10\nl11\nchanged\n",
    )
    .unwrap();
    let path = dir.to_str().unwrap();

    let unfiltered =
        working_file_differences(path, "file.txt", DiffLayout::Hunks, DiffWhitespace::None)
            .unwrap();
    assert_eq!(unfiltered.diff.hunks.len(), 2);
    assert_eq!(unfiltered.differences.len(), 2);

    let filtered =
        working_file_differences(path, "file.txt", DiffLayout::Hunks, DiffWhitespace::Change)
            .unwrap();
    assert_eq!(filtered.diff.hunks.len(), 1);
    assert_eq!(
        changed_contents(&filtered.diff),
        vec![("del", "l12"), ("add", "changed")]
    );
    assert!(
        filtered.differences.is_empty(),
        "partial differences must be empty when whitespace ignoring is active"
    );

    // WholeFile layout also respects whitespace and returns empty differences.
    let whole =
        working_file_differences(path, "file.txt", DiffLayout::WholeFile, DiffWhitespace::All)
            .unwrap();
    assert!(whole.whole_file);
    assert_eq!(
        changed_contents(&whole.diff),
        vec![("del", "l12"), ("add", "changed")]
    );
    assert!(whole.differences.is_empty());

    let _ = fs::remove_dir_all(&dir);
}

#[cfg(unix)]
#[test]
fn metadata_only_mode_change_is_not_flagged_as_whitespace_only() {
    use std::os::unix::fs::PermissionsExt;

    let dir = git_init("ws-mode-only");
    fs::write(dir.join("run.sh"), "#!/bin/sh\necho hi\n").unwrap();
    git_ok(&dir, &["add", "run.sh"]);
    git_ok(&dir, &["commit", "-q", "-m", "initial"]);

    // Commit a mode-only (+x) change with identical content.
    let mut perms = fs::metadata(dir.join("run.sh")).unwrap().permissions();
    perms.set_mode(0o755);
    fs::set_permissions(dir.join("run.sh"), perms).unwrap();
    git_ok(&dir, &["add", "run.sh"]);
    git_ok(&dir, &["commit", "-q", "-m", "chmod +x"]);
    let chmod_oid = git_stdout(&dir, &["rev-parse", "HEAD"]);

    // Flip mode back in the working tree without editing content.
    let mut perms = fs::metadata(dir.join("run.sh")).unwrap().permissions();
    perms.set_mode(0o644);
    fs::set_permissions(dir.join("run.sh"), perms).unwrap();

    let path = dir.to_str().unwrap();
    let committed = commit_file_diff(
        path,
        &chmod_oid,
        "run.sh",
        DiffLimit::Capped,
        DiffWhitespace::All,
        DiffLayout::Hunks,
    )
    .unwrap();
    assert!(committed.hunks.is_empty());
    assert!(
        !committed.whitespace_only,
        "committed chmod-only change must not claim whitespace_only"
    );

    let unstaged = file_diff(
        path,
        "run.sh",
        IndexSide::Unstaged,
        DiffLimit::Capped,
        DiffWhitespace::All,
        DiffLayout::Hunks,
    )
    .unwrap();
    assert!(unstaged.hunks.is_empty());
    assert!(
        !unstaged.whitespace_only,
        "working-tree chmod-only change must not claim whitespace_only"
    );

    let inc =
        working_file_differences(path, "run.sh", DiffLayout::Hunks, DiffWhitespace::All).unwrap();
    assert!(inc.diff.hunks.is_empty());
    assert!(
        !inc.diff.whitespace_only,
        "Include-view chmod-only change must not claim whitespace_only"
    );

    let _ = fs::remove_dir_all(&dir);
}
