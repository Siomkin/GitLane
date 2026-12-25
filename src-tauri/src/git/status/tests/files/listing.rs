//! `list_repo_files` (the worktree listing) and `list_commit_files` (a
//! commit's full tree): what they include, what they skip, the bound, and
//! bad-oid behavior.

use super::super::support::*;
use crate::git::status::{list_commit_files, list_repo_files};

#[test]
fn list_repo_files_tracks_index_untracked_ignored_and_deleted() {
    let dir = std::env::temp_dir().join(format!("gitlane-list-files-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(dir.join("src")).unwrap();
    let repo = Repository::init(&dir).unwrap();
    commit(&repo, &dir, "tracked.txt", "one\n");
    fs::write(dir.join("src/nested.txt"), "nested\n").unwrap();
    {
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("src/nested.txt")).unwrap();
        index.write().unwrap();
    }
    commit_index(&repo, "nested");

    // Untracked file shows up; ignored file does not; a tracked file deleted
    // from the worktree (but still in the index) is dropped.
    fs::write(dir.join("untracked.txt"), "new\n").unwrap();
    fs::write(dir.join(".gitignore"), "ignored.log\n").unwrap();
    fs::write(dir.join("ignored.log"), "noise\n").unwrap();
    fs::write(dir.join("gone.txt"), "bye\n").unwrap();
    {
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("gone.txt")).unwrap();
        index.write().unwrap();
    }
    fs::remove_file(dir.join("gone.txt")).unwrap();

    let path = dir.to_str().unwrap();
    let listing = list_repo_files(path).unwrap();
    assert!(!listing.truncated, "a handful of files is not truncated");
    let files = listing.paths;
    assert!(files.contains(&"tracked.txt".to_string()), "{files:?}");
    assert!(files.contains(&"src/nested.txt".to_string()), "{files:?}");
    assert!(files.contains(&"untracked.txt".to_string()), "{files:?}");
    assert!(files.contains(&".gitignore".to_string()), "{files:?}");
    assert!(!files.contains(&"ignored.log".to_string()), "{files:?}");
    assert!(!files.contains(&"gone.txt".to_string()), "{files:?}");
    // Sorted output — the frontend tree builder relies on it.
    let mut sorted = files.clone();
    sorted.sort();
    assert_eq!(files, sorted);

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn list_repo_files_skips_gitlink_submodule_entries() {
    let dir =
        std::env::temp_dir().join(format!("gitlane-list-gitlink-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let repo = Repository::init(&dir).unwrap();
    commit(&repo, &dir, "real.txt", "hi\n");

    // Add a gitlink (submodule commit) index entry by hand — mode 0o160000.
    {
        let mut index = repo.index().unwrap();
        let entry = git2::IndexEntry {
            ctime: git2::IndexTime::new(0, 0),
            mtime: git2::IndexTime::new(0, 0),
            dev: 0,
            ino: 0,
            mode: 0o160000,
            uid: 0,
            gid: 0,
            file_size: 0,
            id: git2::Oid::from_str("0123456789012345678901234567890123456789").unwrap(),
            flags: 0,
            flags_extended: 0,
            path: b"vendor/sub".to_vec(),
        };
        index.add(&entry).unwrap();
        index.write().unwrap();
    }

    let files = list_repo_files(dir.to_str().unwrap()).unwrap().paths;
    assert!(files.contains(&"real.txt".to_string()), "{files:?}");
    assert!(
        !files.contains(&"vendor/sub".to_string()),
        "gitlink listed: {files:?}"
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn list_repo_files_is_bounded_and_flags_truncation() {
    use crate::git::status::files::{MAX_REPO_FILES, bound_paths};
    use std::collections::BTreeSet;

    // The shipped bound is part of the IPC contract (docs/rules/
    // architecture-rules-rust.md §1a) — pin it so a silent bump is a test change.
    assert_eq!(MAX_REPO_FILES, 50_000);

    // The cap is injected so cap+1 costs a few strings, not 50 001 real files.
    let cap = 4;
    let paths = |n: usize| {
        (0..n)
            .map(|i| format!("f{i:03}.txt"))
            .collect::<BTreeSet<_>>()
    };

    // Exactly at the cap: everything is returned and nothing is flagged.
    let at_cap = bound_paths(paths(cap), cap);
    assert_eq!(at_cap.paths.len(), cap);
    assert!(!at_cap.truncated);

    // One past the cap: the response is cut to the cap, flagged, and keeps the
    // sorted prefix (the frontend tree builder relies on the ordering).
    let over_cap = bound_paths(paths(cap + 1), cap);
    assert!(over_cap.truncated, "cap + 1 paths must flag truncation");
    assert_eq!(over_cap.paths.len(), cap);
    assert_eq!(over_cap.paths[0], "f000.txt");
    assert_eq!(over_cap.paths[cap - 1], format!("f{:03}.txt", cap - 1));

    // Empty is the degenerate not-truncated case.
    assert!(!bound_paths(BTreeSet::new(), cap).truncated);
}

#[test]
fn list_commit_files_lists_the_full_tree_at_a_commit() {
    let dir = std::env::temp_dir().join(format!(
        "gitlane-list-commit-files-test-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(dir.join("src")).unwrap();
    let repo = Repository::init(&dir).unwrap();
    commit(&repo, &dir, "a.txt", "one\n");
    fs::write(dir.join("src/nested.ts"), "export {};\n").unwrap();
    {
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("src/nested.ts")).unwrap();
        index.write().unwrap();
    }
    let earlier = commit_index(&repo, "nested");

    // The next commit deletes a.txt and adds b.txt — the earlier commit's
    // listing must keep showing what *that* commit snapshotted.
    let later = remove_commit(&repo, &dir, "a.txt");
    fs::write(dir.join("b.txt"), "new\n").unwrap();
    {
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("b.txt")).unwrap();
        index.write().unwrap();
    }
    let head = commit_index(&repo, "add b");
    assert_ne!(earlier, head);

    let at_earlier = list_commit_files(dir.to_str().unwrap(), &earlier.to_string()).unwrap();
    assert!(!at_earlier.truncated);
    assert_eq!(at_earlier.paths, vec!["a.txt", "src/nested.ts"]);

    let at_head = list_commit_files(dir.to_str().unwrap(), &head.to_string()).unwrap();
    assert_eq!(at_head.paths, vec!["b.txt", "src/nested.ts"]);
    assert!(at_head.paths.contains(&"b.txt".to_string()));
    assert!(!at_head.paths.contains(&"a.txt".to_string()));

    // The tree is immutable — the worktree's current state is irrelevant to a
    // historical listing (unlike `list_repo_files`, which mirrors the disk).
    fs::remove_file(dir.join("src/nested.ts")).unwrap();
    assert_eq!(
        list_commit_files(dir.to_str().unwrap(), &later.to_string())
            .unwrap()
            .paths,
        vec!["src/nested.ts"]
    );

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn list_commit_files_skips_gitlinks_and_flags_truncation() {
    use crate::git::status::files::MAX_REPO_FILES;

    let dir = std::env::temp_dir().join(format!(
        "gitlane-list-commit-files-bound-test-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let repo = Repository::init(&dir).unwrap();

    // One blob referenced by cap + 1 entries, plus a submodule gitlink the
    // listing must skip: cap + 1 real paths survive the bound, the gitlink
    // never appears.
    let blob = repo.blob(b"x").unwrap();
    let mut vendor = repo.treebuilder(None).unwrap();
    vendor
        .insert(
            "sub",
            git2::Oid::from_str("0123456789012345678901234567890123456789").unwrap(),
            0o160000_i32,
        )
        .unwrap();
    let mut builder = repo.treebuilder(None).unwrap();
    for i in 0..MAX_REPO_FILES + 1 {
        builder
            .insert(format!("f{i:05}.txt"), blob, 0o100644_i32)
            .unwrap();
    }
    builder
        .insert("vendor", vendor.write().unwrap(), 0o040000_i32)
        .unwrap();
    let tree = repo.find_tree(builder.write().unwrap()).unwrap();
    let sig = Signature::now("Bench", "bench@example.test").unwrap();
    let oid = repo
        .commit(Some("HEAD"), &sig, &sig, "big tree", &tree, &[])
        .unwrap();

    let listing = list_commit_files(dir.to_str().unwrap(), &oid.to_string()).unwrap();
    assert!(listing.truncated, "cap + 1 paths must flag truncation");
    assert_eq!(listing.paths.len(), MAX_REPO_FILES);
    assert_eq!(listing.paths[0], "f00000.txt");
    assert_eq!(
        listing.paths[MAX_REPO_FILES - 1],
        format!("f{:05}.txt", MAX_REPO_FILES - 1)
    );
    let mut sorted = listing.paths.clone();
    sorted.sort();
    assert_eq!(listing.paths, sorted);
    assert!(!listing.paths.contains(&"vendor/sub".to_string()));

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn list_commit_files_empty_tree_and_bad_oids() {
    let dir = std::env::temp_dir().join(format!(
        "gitlane-list-commit-files-empty-test-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let repo = Repository::init(&dir).unwrap();

    // A commit with an empty tree (plumbing-legal) lists empty, not truncated.
    let tree = repo
        .find_tree(repo.treebuilder(None).unwrap().write().unwrap())
        .unwrap();
    let sig = Signature::now("Bench", "bench@example.test").unwrap();
    let oid = repo
        .commit(Some("HEAD"), &sig, &sig, "empty", &tree, &[])
        .unwrap();
    let listing = list_commit_files(dir.to_str().unwrap(), &oid.to_string()).unwrap();
    assert!(listing.paths.is_empty());
    assert!(!listing.truncated);

    // A syntactically valid oid naming no commit, and a non-commit object,
    // both error — the panel surfaces its listing-failure state.
    let missing = git2::Oid::from_str("ffffffffffffffffffffffffffffffffffffffff").unwrap();
    assert!(list_commit_files(dir.to_str().unwrap(), &missing.to_string()).is_err());
    let blob = repo.blob(b"x").unwrap();
    assert!(list_commit_files(dir.to_str().unwrap(), &blob.to_string()).is_err());
    assert!(list_commit_files(dir.to_str().unwrap(), "nope").is_err());

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn list_commit_files_skips_non_utf8_directories_without_failing_valid_siblings() {
    let dir = std::env::temp_dir().join(format!(
        "gitlane-list-commit-files-non-utf8-test-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let repo = Repository::init(&dir).unwrap();

    let blob = repo.blob(b"ok\n").unwrap();
    let mut sub = repo.treebuilder(None).unwrap();
    sub.insert("inside.txt", blob, 0o100644_i32).unwrap();
    let sub_oid = sub.write().unwrap();

    let mut root = repo.treebuilder(None).unwrap();
    root.insert("regular.txt", blob, 0o100644_i32).unwrap();
    // Non-UTF-8 directory name: descending into it would make git2's
    // `git_tree_walk` fail when decoding `root`, dropping `regular.txt`.
    root.insert(b"bad-\xff-dir".as_slice(), sub_oid, 0o040000_i32)
        .unwrap();
    let tree = repo.find_tree(root.write().unwrap()).unwrap();
    let sig = Signature::now("Bench", "bench@example.test").unwrap();
    let oid = repo
        .commit(Some("HEAD"), &sig, &sig, "non-utf8 dir", &tree, &[])
        .unwrap();

    let listing = list_commit_files(dir.to_str().unwrap(), &oid.to_string()).unwrap();
    assert_eq!(listing.paths, vec!["regular.txt".to_string()]);
    assert!(!listing.truncated);

    let _ = fs::remove_dir_all(&dir);
}
