//! The worktree text read behind the read-only viewer: caps, binary flags,
//! lease guarantees, race refusal, and the git-metadata path guards.

use super::super::support::*;
use crate::git::status::repo_file_text;

#[test]
fn repo_file_text_reads_truncates_and_flags_binary() {
    let dir = std::env::temp_dir().join(format!("gitlane-file-text-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let repo = Repository::init(&dir).unwrap();
    commit(&repo, &dir, "plain.txt", "hello\nworld\n");
    let path = dir.to_str().unwrap();

    let plain = repo_file_text(path, "plain.txt", None).unwrap();
    assert_eq!(plain.text.as_deref(), Some("hello\nworld\n"));
    assert!(!plain.truncated && !plain.binary);
    assert_eq!(plain.size, 12);
    assert!(plain.expected_state.is_some());

    // A client cap may only lower the limit; content past it is cut.
    fs::write(dir.join("big.txt"), "a".repeat(64)).unwrap();
    let capped = repo_file_text(path, "big.txt", Some(16)).unwrap();
    assert!(capped.truncated);
    assert_eq!(capped.size, 64);
    assert_eq!(capped.text.as_deref().map(|t| t.len()), Some(16));
    assert!(capped.expected_state.is_none());

    fs::write(dir.join("blob.bin"), [0u8, 159, 146, 150]).unwrap();
    let binary = repo_file_text(path, "blob.bin", None).unwrap();
    assert!(binary.binary);
    assert!(binary.text.is_none());
    assert!(binary.expected_state.is_none());

    // Displayable-but-lossy bytes and a NUL beyond Git's 8 KiB binary sniff
    // window are still never editable: no lease means the frontend cannot save
    // replacement characters or late binary data over the source bytes.
    fs::write(dir.join("invalid-utf8.txt"), [b'a', 0xff, b'b']).unwrap();
    let invalid = repo_file_text(path, "invalid-utf8.txt", None).unwrap();
    assert!(!invalid.binary && !invalid.truncated);
    assert!(invalid.text.is_some());
    assert!(invalid.expected_state.is_none());

    let mut late_nul = vec![b'x'; 9000];
    late_nul.push(0);
    fs::write(dir.join("late-nul.txt"), late_nul).unwrap();
    let late_nul = repo_file_text(path, "late-nul.txt", None).unwrap();
    assert!(!late_nul.binary && !late_nul.truncated);
    assert!(late_nul.expected_state.is_none());

    // A deleted file (or one under a now-missing directory) is typed as
    // missing, so the viewer closes on `code: "fileMissing"`, not on wording.
    let code = |file: &str| {
        let error = repo_file_text(path, file, None).unwrap_err();
        crate::git::types::CommandError::from(error).code
    };
    assert_eq!(code("deleted.txt").as_deref(), Some("fileMissing"));
    assert_eq!(code("gone-dir/deleted.txt").as_deref(), Some("fileMissing"));
    fs::create_dir_all(dir.join("a-dir")).unwrap();
    assert_eq!(code("a-dir").as_deref(), Some("fileMissing"));
    fs::write(dir.join("not-a-dir"), "x").unwrap();
    assert_eq!(code("not-a-dir/child.txt").as_deref(), Some("fileMissing"));

    // Traversal and non-regular entries are refused.
    assert!(repo_file_text(path, "../outside.txt", None).is_err());
    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;

        symlink(dir.join("plain.txt"), dir.join("link.txt")).unwrap();
        assert!(repo_file_text(path, "link.txt", None).is_err());

        let outside = dir.with_extension("viewer-outside");
        let _ = fs::remove_dir_all(&outside);
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.txt"), "outside secret\n").unwrap();
        symlink(&outside, dir.join("ancestor-link")).unwrap();
        assert!(repo_file_text(path, "ancestor-link/secret.txt", None).is_err());
        assert!(read_binary_blob(path, None, Some("ancestor-link/secret.txt"), None).is_err());
        let _ = fs::remove_dir_all(&outside);
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn repo_file_text_rejects_growth_truncation_and_replacement_during_read() {
    use crate::git::worktree_fs::set_read_prefix_test_hook;

    let dir = std::env::temp_dir().join(format!(
        "gitlane-file-text-race-test-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let repo = Repository::init(&dir).unwrap();
    commit(&repo, &dir, "race.txt", &"x".repeat(64));
    let path = dir.to_str().unwrap();

    let file = dir.join("race.txt");
    let growing = file.clone();
    set_read_prefix_test_hook(move || {
        use std::io::Write as _;
        let mut handle = fs::OpenOptions::new().append(true).open(growing).unwrap();
        handle.write_all(b"growth").unwrap();
    });
    assert!(repo_file_text(path, "race.txt", None).is_err());

    fs::write(&file, "x".repeat(64)).unwrap();
    let truncating = file.clone();
    set_read_prefix_test_hook(move || fs::write(truncating, b"short").unwrap());
    assert!(repo_file_text(path, "race.txt", None).is_err());

    fs::write(&file, "x".repeat(64)).unwrap();
    let replacing = file;
    set_read_prefix_test_hook(move || {
        let replacement = replacing.with_extension("replacement");
        fs::write(&replacement, "x".repeat(64)).unwrap();
        fs::rename(replacement, replacing).unwrap();
    });
    // This is deliberately a truncated read; display-only prefixes need the
    // same held-descriptor/path coherence as complete editable reads.
    assert!(repo_file_text(path, "race.txt", Some(16)).is_err());

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn worktree_content_reads_refuse_git_metadata() {
    let dir = std::env::temp_dir().join(format!(
        "gitlane-file-text-git-metadata-test-{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(dir.join("nested/.gIt/hooks")).unwrap();
    fs::create_dir_all(dir.join("docs/.github")).unwrap();
    let repo = Repository::init(&dir).unwrap();
    commit(&repo, &dir, ".gitignore", "target\n");
    fs::write(dir.join("nested/.gIt/hooks/pre-commit"), "#!/bin/sh\n").unwrap();
    fs::write(dir.join("docs/.github/notes.md"), "notes\n").unwrap();
    let path = dir.to_str().unwrap();

    for file in [
        ".git/config",
        ".GIT/config",
        ".git/index",
        "nested/.gIt/hooks/pre-commit",
    ] {
        assert!(repo_file_text(path, file, None).is_err(), "{file}");
        assert!(
            read_binary_blob(path, None, Some(file), None).is_err(),
            "{file}"
        );
    }
    let ignore = repo_file_text(path, ".gitignore", None).unwrap();
    assert_eq!(ignore.text.as_deref(), Some("target\n"));
    let notes = repo_file_text(path, "docs/.github/notes.md", None).unwrap();
    assert_eq!(notes.text.as_deref(), Some("notes\n"));

    let _ = fs::remove_dir_all(&dir);
}
