//! Edge-case tests for `whitespace_only`: zero-byte file additions and
//! deletions must never claim that a whitespace filter hid content changes.

use super::support::*;

#[test]
fn empty_file_add_and_delete_are_not_flagged_as_whitespace_only() {
    let dir = git_init("ws-empty-add-del");
    let repo = Repository::open(&dir).unwrap();
    commit(&repo, &dir, "seed.txt", "seed\n");
    let add_oid = commit(&repo, &dir, "empty.txt", "").to_string();
    let del_oid = remove_commit(&repo, &dir, "empty.txt").to_string();
    fs::write(dir.join("empty_staged.txt"), "").unwrap();
    git_ok(&dir, &["add", "empty_staged.txt"]);
    fs::write(dir.join("empty_unstaged.txt"), "").unwrap();

    let path = dir.to_str().unwrap();

    for (label, diff) in [
        (
            "commit add",
            commit_file_diff(
                path,
                &add_oid,
                "empty.txt",
                DiffLimit::Capped,
                DiffWhitespace::All,
                DiffLayout::Hunks,
            )
            .unwrap(),
        ),
        (
            "commit del",
            commit_file_diff(
                path,
                &del_oid,
                "empty.txt",
                DiffLimit::Capped,
                DiffWhitespace::All,
                DiffLayout::Hunks,
            )
            .unwrap(),
        ),
        (
            "selection add",
            selection_diff_file(
                path,
                std::slice::from_ref(&add_oid),
                "empty.txt",
                DiffLimit::Capped,
                DiffWhitespace::All,
                DiffLayout::Hunks,
            )
            .unwrap(),
        ),
        (
            "selection del",
            selection_diff_file(
                path,
                std::slice::from_ref(&del_oid),
                "empty.txt",
                DiffLimit::Capped,
                DiffWhitespace::All,
                DiffLayout::Hunks,
            )
            .unwrap(),
        ),
        (
            "staged empty add",
            file_diff(
                path,
                "empty_staged.txt",
                IndexSide::Staged,
                DiffLimit::Capped,
                DiffWhitespace::All,
                DiffLayout::Hunks,
            )
            .unwrap(),
        ),
        (
            "unstaged empty add",
            file_diff(
                path,
                "empty_unstaged.txt",
                IndexSide::Unstaged,
                DiffLimit::Capped,
                DiffWhitespace::All,
                DiffLayout::Hunks,
            )
            .unwrap(),
        ),
    ] {
        assert!(diff.hunks.is_empty(), "{label} should have no hunks");
        assert!(
            !diff.whitespace_only,
            "{label} must not be flagged as whitespace_only"
        );
    }

    drop(repo);
    let _ = fs::remove_dir_all(&dir);
}
