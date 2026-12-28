//! Renames in committed diffs: single commits, ranges, merge parents and
//! stashes list a move once, and the per-file diff agrees with that row.

use super::super::tree_diff::MAX_RENAME_PAIRS;
use super::support::*;
use crate::git::types::{ChangeStatus, FileChange, FileDiff};

const BASE: &str = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n";

/// `pure.txt` and `edited.txt`, committed on `main`.
fn repo_with_two_files(tag: &str) -> PathBuf {
    let dir = git_init(tag);
    fs::write(dir.join("pure.txt"), BASE).unwrap();
    fs::write(dir.join("edited.txt"), BASE.to_uppercase()).unwrap();
    git_ok(&dir, &["add", "."]);
    git_ok(&dir, &["commit", "-qm", "base"]);
    dir
}

fn move_pure(dir: &Path) {
    git_ok(dir, &["mv", "pure.txt", "pure-moved.txt"]);
}

fn move_with_edit(dir: &Path) {
    git_ok(dir, &["mv", "edited.txt", "edited-moved.txt"]);
    let text = BASE.to_uppercase().replace("FIVE\n", "changed\n");
    fs::write(dir.join("edited-moved.txt"), text).unwrap();
}

fn commit_file(path: &str, oid: &str, file: &str) -> FileDiff {
    commit_file_diff(
        path,
        oid,
        file,
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .unwrap()
}

fn range_file(path: &str, base: &str, head: &str, file: &str) -> FileDiff {
    diff_range_file(
        path,
        base,
        head,
        file,
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .unwrap()
}

fn compare_file(path: &str, base: &str, head: &str, file: &str) -> FileDiff {
    compare_file_diff(
        path,
        base,
        Some(head),
        file,
        DiffLimit::Capped,
        DiffWhitespace::None,
        DiffLayout::Hunks,
    )
    .unwrap()
}

/// `rows` is exactly the given renames (`old`, `new`, changed lines per side),
/// and each file's own diff reports the same status and counts.
fn assert_renames(
    rows: &[FileChange],
    expected: &[(&str, &str, usize)],
    diff: impl Fn(&str) -> FileDiff,
) {
    let listed: Vec<_> = rows
        .iter()
        .map(|f| {
            let old = f.previous_path.as_deref().unwrap_or("");
            (old, f.path.as_str(), f.status, f.add, f.del)
        })
        .collect();
    let wanted: Vec<_> = expected
        .iter()
        .map(|&(old, new, n)| (old, new, ChangeStatus::Renamed, n, n))
        .collect();
    assert_eq!(listed, wanted);
    for &(_, new, n) in expected {
        let file = diff(new);
        assert_eq!(
            (file.status, file.add, file.del),
            (ChangeStatus::Renamed, n, n),
            "{new}"
        );
        assert_eq!(file.hunks.is_empty(), n == 0, "{new}");
    }
}

const BOTH: [(&str, &str, usize); 2] = [
    ("edited.txt", "edited-moved.txt", 1),
    ("pure.txt", "pure-moved.txt", 0),
];

#[test]
fn a_commit_and_a_range_list_a_move_once() {
    let dir = repo_with_two_files("commit-renames");
    move_pure(&dir);
    move_with_edit(&dir);
    git_ok(&dir, &["commit", "-qam", "move"]);
    let path = dir.to_str().unwrap();
    let head = git_stdout(&dir, &["rev-parse", "HEAD"]);

    let range = diff_range(path, "HEAD~1", "HEAD").unwrap();
    assert_renames(&range, &BOTH, |f| range_file(path, "HEAD~1", "HEAD", f));
    let commit = commit_files(path, &head).unwrap();
    assert_renames(&commit, &BOTH, |f| commit_file(path, &head, f));
    // The compare view reads the same two commits the same way.
    let compare = compare_refs(path, "HEAD~1", Some("HEAD")).unwrap().files;
    assert_eq!(format!("{range:?}"), format!("{compare:?}"));

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn both_parents_of_a_merge_list_the_other_sides_move_once() {
    let dir = repo_with_two_files("merge-renames");
    git_ok(&dir, &["checkout", "-qb", "feat"]);
    move_with_edit(&dir);
    git_ok(&dir, &["commit", "-qam", "move edited"]);
    git_ok(&dir, &["checkout", "-q", "main"]);
    move_pure(&dir);
    git_ok(&dir, &["commit", "-qm", "move pure"]);
    git_ok(&dir, &["merge", "-q", "--no-ff", "-m", "merge", "feat"]);
    let path = dir.to_str().unwrap();
    let merge = git_stdout(&dir, &["rev-parse", "HEAD"]);

    let first = commit_files(path, &merge).unwrap();
    assert_renames(&first, &BOTH[..1], |f| commit_file(path, &merge, f));
    let second = diff_range(path, "feat", &merge).unwrap();
    assert_renames(&second, &BOTH[1..], |f| range_file(path, "feat", &merge, f));

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn a_stash_lists_a_move_once() {
    // The stash's index tree still deletes the old paths; the worktree tree's
    // renames already account for them.
    let dir = repo_with_two_files("stash-renames");
    move_pure(&dir);
    move_with_edit(&dir);
    git_ok(&dir, &["stash", "push", "-qm", "move"]);
    let path = dir.to_str().unwrap();
    let stash = git_stdout(&dir, &["rev-parse", "stash@{0}"]);

    let files = commit_files(path, &stash).unwrap();
    assert_renames(&files, &BOTH, |f| commit_file(path, &stash, f));

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn a_stash_keeps_a_staged_deletion_whose_path_is_back_in_the_worktree() {
    // Staged as a move, then the old file was put back: the worktree tree holds
    // both paths, so only the index records the deletion. Pairing the index too
    // would fold it into a row the worktree already claimed.
    let dir = repo_with_two_files("stash-staged-delete");
    move_pure(&dir);
    fs::write(dir.join("pure.txt"), BASE).unwrap();
    git_ok(&dir, &["stash", "push", "-qm", "move"]);
    let path = dir.to_str().unwrap();
    let stash = git_stdout(&dir, &["rev-parse", "stash@{0}"]);

    let files = commit_files(path, &stash).unwrap();
    let rows: Vec<_> = files.iter().map(|f| (f.path.as_str(), f.status)).collect();
    assert_eq!(
        rows,
        [
            ("pure-moved.txt", ChangeStatus::Added),
            ("pure.txt", ChangeStatus::Deleted),
        ]
    );
    for (file, status) in rows {
        assert_eq!(commit_file(path, &stash, file).status, status, "{file}");
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn a_file_split_in_two_pairs_only_the_new_file_the_list_pairs() {
    // One source, two similar targets: the list pairs the closest and lists the
    // other as added, and opening that one must still show its content.
    let dir = repo_with_two_files("split-renames");
    git_ok(&dir, &["rm", "-q", "pure.txt"]);
    fs::write(dir.join("close.txt"), BASE.replace("five\n", "5\n")).unwrap();
    let far = BASE.replace("five\n", "5\n").replace("six\n", "6\n");
    fs::write(dir.join("far.txt"), far).unwrap();
    git_ok(&dir, &["add", "."]);
    git_ok(&dir, &["commit", "-qm", "split"]);
    let path = dir.to_str().unwrap();
    let head = git_stdout(&dir, &["rev-parse", "HEAD"]);

    for row in commit_files(path, &head).unwrap() {
        for file in [
            commit_file(path, &head, &row.path),
            compare_file(path, "HEAD~1", "HEAD", &row.path),
        ] {
            assert_eq!(
                (file.status, file.add, file.del),
                (row.status, row.add, row.del),
                "{}",
                row.path
            );
        }
    }
    assert_eq!(
        commit_file(path, &head, "far.txt").status,
        ChangeStatus::Added
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn a_copy_in_a_stash_keeps_the_row_of_its_modified_source() {
    // `diff.renames = copies` pairs a new file with a source that is still there.
    let dir = repo_with_two_files("stash-copies");
    git_ok(&dir, &["config", "diff.renames", "copies"]);
    fs::write(dir.join("copy.txt"), BASE).unwrap();
    fs::write(dir.join("pure.txt"), BASE.replace("five\n", "5\n")).unwrap();
    git_ok(&dir, &["add", "."]);
    git_ok(&dir, &["stash", "push", "-qm", "copy"]);
    let path = dir.to_str().unwrap();
    let stash = git_stdout(&dir, &["rev-parse", "stash@{0}"]);

    let files = commit_files(path, &stash).unwrap();
    let rows: Vec<_> = files.iter().map(|f| (f.path.as_str(), f.status)).collect();
    assert_eq!(
        rows,
        [
            ("copy.txt", ChangeStatus::Copied),
            ("pure.txt", ChangeStatus::Modified),
        ]
    );
    for (file, status) in rows {
        assert_eq!(commit_file(path, &stash, file).status, status, "{file}");
    }

    let _ = fs::remove_dir_all(&dir);
}

#[cfg(unix)]
#[test]
fn a_stash_keeps_the_new_file_at_a_moved_files_old_path() {
    // The old path came back as a symlink: libgit2 splits that type change into
    // a deletion (the rename's source) and an addition, which is its own row.
    let dir = git_init("stash-typechange");
    fs::write(dir.join("z.txt"), BASE).unwrap();
    git_ok(&dir, &["add", "."]);
    git_ok(&dir, &["commit", "-qm", "base"]);
    git_ok(&dir, &["mv", "z.txt", "a.txt"]);
    std::os::unix::fs::symlink("a.txt", dir.join("z.txt")).unwrap();
    git_ok(&dir, &["add", "-A"]);
    git_ok(&dir, &["stash", "push", "-qm", "swap"]);
    let path = dir.to_str().unwrap();
    let stash = git_stdout(&dir, &["rev-parse", "stash@{0}"]);

    let files = commit_files(path, &stash).unwrap();
    let rows: Vec<_> = files.iter().map(|f| (f.path.as_str(), f.status)).collect();
    assert_eq!(
        rows,
        [
            ("a.txt", ChangeStatus::Renamed),
            ("z.txt", ChangeStatus::Added),
        ]
    );
    for (file, status) in rows {
        assert_eq!(commit_file(path, &stash, file).status, status, "{file}");
    }

    let _ = fs::remove_dir_all(&dir);
}

/// Commit exactly `files` (name, text), without going through a worktree.
fn commit_tree(repo: &Repository, files: &[(String, String)]) -> String {
    let mut tree = repo.treebuilder(None).unwrap();
    for (name, text) in files {
        let blob = repo.blob(text.as_bytes()).unwrap();
        tree.insert(name, blob, 0o100_644).unwrap();
    }
    let tree = repo.find_tree(tree.write().unwrap()).unwrap();
    let sig = Signature::now("Bench", "bench@example.test").unwrap();
    let parent = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
    let parents: Vec<&git2::Commit<'_>> = parent.iter().collect();
    repo.commit(Some("HEAD"), &sig, &sig, "tree", &tree, &parents)
        .unwrap()
        .to_string()
}

/// `named` plus `count` unrelated one-line files called `<side>-<n>`.
fn with_filler(named: &[(&str, &str)], side: &str, count: usize) -> Vec<(String, String)> {
    let named = named.iter().map(|&(n, t)| (n.to_string(), t.to_string()));
    let filler = (0..count).map(|n| (format!("{side}-{n:04}"), format!("{side} {n}\n")));
    named.chain(filler).collect()
}

/// The commit list, the compare list and both per-file diffs give each path `status`.
fn assert_statuses(path: &str, base: &str, head: &str, expected: &[(&str, ChangeStatus)]) {
    let commit = commit_files(path, head).unwrap();
    let compare = compare_refs(path, base, Some(head)).unwrap().files;
    assert_eq!(format!("{commit:?}"), format!("{compare:?}"));
    for &(name, status) in expected {
        let row = commit.iter().find(|f| f.path == name).unwrap();
        assert_eq!(row.status, status, "{name}");
        assert_eq!(commit_file(path, head, name).status, status, "{name}");
        let compared = compare_file(path, base, head, name);
        assert_eq!(compared.status, status, "{name}");
    }
}

// Both tests put a source after the 1,000th deletion, where libgit2's own
// default limit stops looking.

#[test]
fn above_the_pair_limit_every_unchanged_move_is_paired_and_no_edited_one() {
    const ADDED: usize = 1_000;
    let dir = git_temp("rename-above-limit");
    let repo = Repository::init(&dir).unwrap();
    let upper = BASE.to_uppercase();
    let edited = BASE.replace("five\n", "5\n");
    let before = [("a-edited", BASE), ("a-pure", &upper), ("z-pure", "last\n")];
    let after = [
        ("b-edited", &*edited),
        ("b-pure", &upper),
        ("b-late", "last\n"),
    ];
    let deleted = MAX_RENAME_PAIRS / ADDED + 100;
    let base = commit_tree(&repo, &with_filler(&before, "old", deleted));
    let head = commit_tree(&repo, &with_filler(&after, "new", ADDED));

    let expected = [
        ("b-pure", ChangeStatus::Renamed),
        ("b-late", ChangeStatus::Renamed),
        ("b-edited", ChangeStatus::Added),
    ];
    assert_statuses(dir.to_str().unwrap(), &base, &head, &expected);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn below_the_pair_limit_an_edited_move_is_paired_among_many_deletions() {
    let dir = git_temp("rename-below-limit");
    let repo = Repository::init(&dir).unwrap();
    let edited = BASE.replace("five\n", "5\n");
    let base = commit_tree(&repo, &with_filler(&[("z-edited", BASE)], "old", 1_100));
    let head = commit_tree(&repo, &with_filler(&[("b-late", &edited)], "new", 2));

    let expected = [("b-late", ChangeStatus::Renamed)];
    assert_statuses(dir.to_str().unwrap(), &base, &head, &expected);

    let _ = fs::remove_dir_all(&dir);
}
