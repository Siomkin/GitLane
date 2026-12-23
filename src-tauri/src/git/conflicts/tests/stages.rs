//! The index-stage texts `conflict_file` returns beside the worktree copy.

use super::{TempRepo, conflict_repo};
use crate::git::conflicts::{ConflictStage, conflict_file};
use std::process::Command;

#[test]
fn conflict_file_returns_the_three_index_stages_until_staged() {
    let repo = conflict_repo("cf-stages", b"base", b"ours", b"theirs");
    let read = conflict_file(repo.path(), "f.txt", ConflictStage::Unmerged).unwrap();
    assert_eq!(read.base.as_deref(), Some("top\nbase\nbottom\n"));
    assert_eq!(read.ours.as_deref(), Some("top\nours\nbottom\n"));
    assert_eq!(read.theirs.as_deref(), Some("top\ntheirs\nbottom\n"));

    repo.git(&["add", "f.txt"]);
    let staged = conflict_file(repo.path(), "f.txt", ConflictStage::Resolved).unwrap();
    assert!(staged.base.is_none() && staged.ours.is_none() && staged.theirs.is_none());
}

#[test]
fn conflict_file_opens_an_add_add_conflict_without_a_base() {
    let repo = TempRepo::new("cf-add-add");
    repo.init();
    repo.git(&["commit", "-q", "--allow-empty", "-m", "base"]);
    repo.git(&["checkout", "-q", "-b", "other"]);
    std::fs::write(repo.0.join("f.txt"), b"theirs\n").unwrap();
    repo.git(&["add", "f.txt"]);
    repo.git(&["commit", "-qm", "theirs"]);
    repo.git(&["checkout", "-q", "main"]);
    std::fs::write(repo.0.join("f.txt"), b"ours\n").unwrap();
    repo.git(&["add", "f.txt"]);
    repo.git(&["commit", "-qm", "ours"]);
    let _ = repo.git(&["merge", "other"]);

    let read = conflict_file(repo.path(), "f.txt", ConflictStage::Unmerged).unwrap();
    assert!(!read.binary);
    assert!(read.base.is_none());
    assert_eq!(read.ours.as_deref(), Some("ours\n"));
    assert_eq!(read.theirs.as_deref(), Some("theirs\n"));
}

/// Replace the conflict stages of `f.txt` with the given blobs, leaving the
/// worktree text alone.
fn set_stages(repo: &TempRepo, stages: [(&str, &[u8]); 3]) {
    let git = git2::Repository::open(repo.path()).unwrap();
    let mut info = String::from("0 0000000000000000000000000000000000000000\tf.txt\n");
    for (i, (mode, bytes)) in stages.iter().enumerate() {
        let oid = git.blob(bytes).unwrap();
        info.push_str(&format!("{mode} {oid} {}\tf.txt\n", i + 1));
    }
    let mut child = Command::new("git")
        .args(["-C", repo.path(), "update-index", "--index-info"])
        .stdin(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    std::io::Write::write_all(child.stdin.as_mut().unwrap(), info.as_bytes()).unwrap();
    drop(child.stdin.take());
    assert!(child.wait().unwrap().success());
}

#[test]
fn conflict_file_drops_an_unusable_base_but_still_opens() {
    let repo = conflict_repo("cf-bad-base", b"base", b"ours", b"theirs");
    let big = vec![b'x'; crate::git::worktree_fs::MAX_WORKTREE_TEXT_BYTES + 1];
    for (mode, base) in [
        ("100644", &b"nul\0"[..]),
        ("100644", &b"\xff\xfe"[..]),
        ("120000", &b"target"[..]),
        ("100644", &big[..]),
    ] {
        set_stages(
            &repo,
            [(mode, base), ("100644", b"ours\n"), ("100644", b"theirs\n")],
        );
        let read = conflict_file(repo.path(), "f.txt", ConflictStage::Unmerged).unwrap();
        assert!(!read.binary && read.base.is_none());
        assert_eq!(read.ours.as_deref(), Some("ours\n"));
    }
}

#[test]
fn conflict_file_routes_an_unusable_side_to_the_whole_file_picker() {
    let repo = conflict_repo("cf-bad-side", b"base", b"ours", b"theirs");
    let big = vec![b'x'; crate::git::worktree_fs::MAX_WORKTREE_TEXT_BYTES + 1];
    for (mode, theirs, too_large) in [
        ("100644", &b"nul\0"[..], false),
        ("120000", &b"target"[..], false),
        ("100644", &big[..], true),
    ] {
        set_stages(
            &repo,
            [("100644", b"base\n"), ("100644", b"ours\n"), (mode, theirs)],
        );
        let read = conflict_file(repo.path(), "f.txt", ConflictStage::Unmerged).unwrap();
        assert!(read.binary && read.content.is_empty() && read.ours.is_none());
        assert_eq!(read.too_large, too_large);
    }
}
