//! The commit-tree blob read behind the Files tab's commit view: history
//! reads what the commit recorded, immutable (no lease), same caps and
//! binary flag as the worktree read, and the same path-guard class.

use super::super::support::*;
use crate::git::status::commit_file_text;

#[test]
fn commit_file_text_reads_the_commit_blob_not_the_worktree() {
    let dir = std::env::temp_dir().join(format!(
        "gitlane-commit-file-text-test-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let repo = Repository::init(&dir).unwrap();
    let earlier = commit(&repo, &dir, "a.txt", "one\n");
    let path = dir.to_str().unwrap();

    // History, even when the worktree has moved on: the viewer shows the bytes
    // the commit recorded, never what's on disk now.
    fs::write(dir.join("a.txt"), "changed later\n").unwrap();

    let text = commit_file_text(path, &earlier.to_string(), "a.txt").unwrap();
    assert_eq!(text.text.as_deref(), Some("one\n"));
    assert_eq!(text.size, 4);
    assert!(!text.truncated && !text.binary);
    // Immutable source — there is no write-back lease, which is also the
    // frontend's "no edit entry" gate.
    assert!(text.expected_state.is_none());

    // A path absent from that commit is typed missing (code: fileMissing).
    let code = |oid: &str, file: &str| {
        crate::git::types::CommandError::from(commit_file_text(path, oid, file).unwrap_err()).code
    };
    assert_eq!(
        code(&earlier.to_string(), "missing.txt").as_deref(),
        Some("fileMissing")
    );

    // Guards mirror the worktree reader: traversal, git-metadata, and embedded
    // NUL paths are refused with a typed error (never panicking in CString).
    for file in ["../outside.txt", ".git/config", "", "a\0b.txt"] {
        assert_eq!(
            code(&earlier.to_string(), file).as_deref(),
            Some("fileMissing"),
            "{file:?}"
        );
    }

    // A submodule entry is not a readable blob.
    let mut vendor = repo.treebuilder(None).unwrap();
    vendor
        .insert(
            "sub",
            git2::Oid::from_str("0123456789012345678901234567890123456789").unwrap(),
            0o160000_i32,
        )
        .unwrap();
    let mut builder = repo.treebuilder(None).unwrap();
    builder
        .insert("vendor", vendor.write().unwrap(), 0o040000_i32)
        .unwrap();
    let tree = repo.find_tree(builder.write().unwrap()).unwrap();
    let sig = Signature::now("Bench", "bench@example.test").unwrap();
    let with_sub = repo
        .commit(
            Some("HEAD"),
            &sig,
            &sig,
            "gitlink",
            &tree,
            &[&repo.find_commit(earlier).unwrap()],
        )
        .unwrap();
    assert_eq!(
        code(&with_sub.to_string(), "vendor/sub").as_deref(),
        Some("fileMissing")
    );

    // Unresolvable commit oids error (a caller bug, not a "gone file").
    assert!(commit_file_text(path, "ffffffffffffffffffffffffffffffffffffffff", "a.txt").is_err());
    assert!(commit_file_text(path, "nope", "a.txt").is_err());

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn commit_file_text_truncates_and_flags_binary() {
    let dir = std::env::temp_dir().join(format!(
        "gitlane-commit-file-text-caps-test-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let repo = Repository::init(&dir).unwrap();
    let path = dir.to_str().unwrap();

    // Oversized blob: size reports the whole blob, text is the bounded prefix.
    let big = commit_bytes(&repo, &dir, "big.txt", &vec![b'x'; 2 * 1024 * 1024 + 1]);
    let capped = commit_file_text(path, &big.to_string(), "big.txt").unwrap();
    assert!(capped.truncated);
    assert_eq!(capped.size, 2 * 1024 * 1024 + 1);
    assert_eq!(
        capped.text.as_deref().map(|t| t.len()),
        Some(2 * 1024 * 1024)
    );
    assert!(capped.expected_state.is_none());

    // Binary content comes back as a flag, never as bytes.
    let bin = commit_bytes(&repo, &dir, "blob.bin", &[0u8, 159, 146, 150]);
    let binary = commit_file_text(path, &bin.to_string(), "blob.bin").unwrap();
    assert!(binary.binary);
    assert!(binary.text.is_none());
    assert!(!binary.truncated);

    // Blobs above the ODB allocation ceiling short-circuit from the ODB header
    // without inflating into memory: truncated = true, text = None.
    assert_eq!(
        crate::git::status::files::MAX_COMMIT_BLOB_ALLOC_BYTES,
        16 * 1024 * 1024
    );
    let huge = commit_bytes(&repo, &dir, "huge.dat", &[b'z'; 128]);
    let skipped = crate::git::status::files::commit_file_text_with_alloc_cap(
        path,
        &huge.to_string(),
        "huge.dat",
        64,
    )
    .unwrap();
    assert!(skipped.truncated);
    assert!(!skipped.binary);
    assert!(skipped.text.is_none());
    assert_eq!(skipped.size, 128);
    assert!(skipped.expected_state.is_none());

    // Exact `/` segment lookup: a Unix-created literal backslash entry
    // (`dir\file.txt`) and a nested `dir/file.txt` both resolve to their own
    // blobs without backslash-to-slash conversion.
    let backslash_blob = repo.blob(b"literal backslash\n").unwrap();
    let nested_blob = repo.blob(b"nested slash\n").unwrap();
    let mut nested_dir = repo.treebuilder(None).unwrap();
    nested_dir
        .insert("file.txt", nested_blob, 0o100644_i32)
        .unwrap();
    let mut root = repo.treebuilder(None).unwrap();
    root.insert(r"dir\file.txt", backslash_blob, 0o100644_i32)
        .unwrap();
    root.insert("dir", nested_dir.write().unwrap(), 0o040000_i32)
        .unwrap();
    let tree = repo.find_tree(root.write().unwrap()).unwrap();
    let sig = Signature::now("Bench", "bench@example.test").unwrap();
    let both_oid = repo
        .commit(None, &sig, &sig, "backslash vs slash", &tree, &[])
        .unwrap();
    let from_backslash = commit_file_text(path, &both_oid.to_string(), r"dir\file.txt").unwrap();
    let from_slash = commit_file_text(path, &both_oid.to_string(), "dir/file.txt").unwrap();
    assert_eq!(from_backslash.text.as_deref(), Some("literal backslash\n"));
    assert_eq!(from_slash.text.as_deref(), Some("nested slash\n"));

    let _ = fs::remove_dir_all(&dir);
}
