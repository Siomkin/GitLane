use super::{ConflictStage, conflict_file, operation_status};
use crate::git::types::{ConflictKind, OperationKind};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicU32, Ordering};

mod stages;

/// A throwaway temp directory that cleans itself up on drop (mirrors the
/// dependency-free harness in `write.rs` tests).
struct TempRepo(PathBuf);
impl TempRepo {
    fn new(tag: &str) -> Self {
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("gitlane-{tag}-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        TempRepo(dir)
    }
    fn path(&self) -> &str {
        self.0.to_str().unwrap()
    }
    fn git(&self, args: &[&str]) -> std::process::Output {
        Command::new("git")
            .arg("-C")
            .arg(&self.0)
            .args(args)
            .output()
            .expect("git launches in tests")
    }
    fn init(&self) {
        self.git(&["init", "-q", "-b", "main"]);
        self.git(&["config", "user.email", "t@t.t"]);
        self.git(&["config", "user.name", "T"]);
        self.git(&["config", "commit.gpgsign", "false"]);
    }
}
impl Drop for TempRepo {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Stop a merge on a content conflict in `f.txt`. `base`/`ours`/`theirs` are
/// the middle line each commit writes; surrounding bytes are shared context.
fn conflict_repo(tag: &str, base: &[u8], ours: &[u8], theirs: &[u8]) -> TempRepo {
    conflict_repo_at(tag, "f.txt", base, ours, theirs)
}

fn conflict_repo_at(tag: &str, file: &str, base: &[u8], ours: &[u8], theirs: &[u8]) -> TempRepo {
    let repo = TempRepo::new(tag);
    repo.init();
    let body = |mid: &[u8]| {
        let mut v = b"top\n".to_vec();
        v.extend_from_slice(mid);
        v.extend_from_slice(b"\nbottom\n");
        v
    };
    if let Some(parent) = repo.0.join(file).parent() {
        std::fs::create_dir_all(parent).unwrap();
    }
    std::fs::write(repo.0.join(file), body(base)).unwrap();
    repo.git(&["add", file]);
    repo.git(&["commit", "-qm", "base"]);
    repo.git(&["checkout", "-q", "-b", "other"]);
    std::fs::write(repo.0.join(file), body(theirs)).unwrap();
    repo.git(&["commit", "-qam", "theirs"]);
    repo.git(&["checkout", "-q", "main"]);
    std::fs::write(repo.0.join(file), body(ours)).unwrap();
    repo.git(&["commit", "-qam", "ours"]);
    let _ = repo.git(&["merge", "other"]);
    repo
}

#[test]
fn operation_status_reports_merge_with_conflicts() {
    let repo = conflict_repo("op-status", b"base", b"ours", b"theirs");
    let status = operation_status(repo.path()).unwrap();
    assert_eq!(status.kind, OperationKind::Merge);
    assert!(!status.can_skip, "merge has no --skip");
    assert_eq!(status.conflicts.len(), 1);
    assert_eq!(status.conflicts[0].path, "f.txt");
    assert_eq!(status.conflicts[0].kind, ConflictKind::Text);
}

#[test]
fn operation_status_clean_repo_reports_none() {
    let repo = TempRepo::new("op-clean");
    repo.init();
    std::fs::write(repo.0.join("a.txt"), b"hi\n").unwrap();
    repo.git(&["add", "a.txt"]);
    repo.git(&["commit", "-qm", "init"]);
    let status = operation_status(repo.path()).unwrap();
    assert_eq!(status.kind, OperationKind::None);
    assert!(status.conflicts.is_empty());
}

#[test]
fn both_deleted_conflict_reports_deleted_side_both() {
    // A rename/rename conflict leaves the original path with only an ancestor
    // stage (DD): both sides deleted it, neither has a version to keep.
    let repo = TempRepo::new("op-dd");
    repo.init();
    std::fs::write(repo.0.join("orig.txt"), b"one\ntwo\nthree\n").unwrap();
    repo.git(&["add", "orig.txt"]);
    repo.git(&["commit", "-qm", "base"]);
    repo.git(&["checkout", "-q", "-b", "other"]);
    repo.git(&["mv", "orig.txt", "b.txt"]);
    repo.git(&["commit", "-qm", "rename to b"]);
    repo.git(&["checkout", "-q", "main"]);
    repo.git(&["mv", "orig.txt", "a.txt"]);
    repo.git(&["commit", "-qm", "rename to a"]);
    let _ = repo.git(&["merge", "other"]);

    let status = operation_status(repo.path()).unwrap();
    assert_eq!(status.kind, OperationKind::Merge);
    let orig = status
        .conflicts
        .iter()
        .find(|c| c.path == "orig.txt")
        .expect("original path conflicted");
    assert_eq!(orig.kind, ConflictKind::Deleted);
    assert_eq!(
        orig.deleted_side, "both",
        "a DD conflict must not be blamed on one side"
    );
}

#[test]
fn conflict_file_returns_text_with_markers() {
    let repo = conflict_repo("cf-text", b"base", b"ours", b"theirs");
    let content = conflict_file(repo.path(), "f.txt", ConflictStage::Unmerged).unwrap();
    assert!(!content.binary && !content.too_large);
    assert!(content.content.contains("<<<<<<<"));
    assert!(content.content.contains(">>>>>>>"));
}

/// Past the 8 MiB worktree cap the file is flagged too large to merge line by
/// line (not just "binary"), both while conflicted and once staged, and the
/// staged read uses that cap, not the 2 MiB file-view one.
#[test]
fn conflict_file_flags_an_over_cap_file_too_large_on_both_sides_of_staging() {
    let repo = conflict_repo("cf-too-large", b"base\n", b"ours\n", b"theirs\n");
    let big = "line\n".repeat(crate::git::worktree_fs::MAX_WORKTREE_TEXT_BYTES / 5 + 1);
    std::fs::write(repo.0.join("f.txt"), &big).unwrap();

    let conflicted = conflict_file(repo.path(), "f.txt", ConflictStage::Unmerged).unwrap();
    assert!(conflicted.too_large && conflicted.binary);
    assert!(conflicted.content.is_empty());
    assert!(
        conflict_file(repo.path(), "f.txt", ConflictStage::Resolved).is_err(),
        "not staged yet"
    );

    repo.git(&["add", "f.txt"]);
    let staged = conflict_file(repo.path(), "f.txt", ConflictStage::Resolved).unwrap();
    assert!(staged.too_large && staged.binary);
    assert!(
        conflict_file(repo.path(), "f.txt", ConflictStage::Unmerged).is_err(),
        "no longer unmerged"
    );

    // A staged 3 MiB resolution (past the file view's 2 MiB) reads back whole.
    let resolution = "x\n".repeat(3 * 1024 * 1024 / 2);
    std::fs::write(repo.0.join("f.txt"), &resolution).unwrap();
    let staged_text = conflict_file(repo.path(), "f.txt", ConflictStage::Resolved).unwrap();
    assert!(!staged_text.too_large && !staged_text.binary);
    assert_eq!(staged_text.content, resolution);
}

#[cfg(unix)]
#[test]
fn conflict_file_refuses_an_ancestor_symlink() {
    use std::os::unix::fs::symlink;

    let repo = conflict_repo_at(
        "cf-ancestor-symlink",
        "nested/f.txt",
        b"base",
        b"ours",
        b"theirs",
    );
    let outside = repo.0.with_extension("outside");
    let _ = std::fs::remove_dir_all(&outside);
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("f.txt"), "outside secret\n").unwrap();
    std::fs::rename(repo.0.join("nested"), repo.0.join("nested-original")).unwrap();
    symlink(&outside, repo.0.join("nested")).unwrap();

    let result = conflict_file(repo.path(), "nested/f.txt", ConflictStage::Unmerged);

    assert!(result.is_err(), "conflict read must not follow {result:?}");
    let _ = std::fs::remove_dir_all(&outside);
}

#[test]
#[cfg(unix)]
fn conflicted_symlink_classifies_binary_and_is_not_followed() {
    // A conflicted symlink must NOT be read by following the link (it could
    // point outside the repo). It should classify as binary, and a direct
    // `conflict_file` read must return binary/empty rather than the target.
    use std::os::unix::fs::symlink;
    let repo = TempRepo::new("cf-symlink");
    repo.init();
    symlink("base-target", repo.0.join("link")).unwrap();
    repo.git(&["add", "link"]);
    repo.git(&["commit", "-qm", "base"]);
    repo.git(&["checkout", "-q", "-b", "other"]);
    std::fs::remove_file(repo.0.join("link")).unwrap();
    symlink("/etc/passwd", repo.0.join("link")).unwrap();
    repo.git(&["commit", "-qam", "theirs"]);
    repo.git(&["checkout", "-q", "main"]);
    std::fs::remove_file(repo.0.join("link")).unwrap();
    symlink("ours-target", repo.0.join("link")).unwrap();
    repo.git(&["commit", "-qam", "ours"]);
    let _ = repo.git(&["merge", "other"]);

    let status = operation_status(repo.path()).unwrap();
    let link = status
        .conflicts
        .iter()
        .find(|c| c.path == "link")
        .expect("link conflicted");
    assert_eq!(
        link.kind,
        ConflictKind::Binary,
        "symlink conflict must be whole-file"
    );
    // Even called directly, the read must not follow the link to /etc/passwd.
    let content = conflict_file(repo.path(), "link", ConflictStage::Unmerged).unwrap();
    assert!(content.binary);
    assert!(content.content.is_empty());
}

#[test]
fn conflict_file_treats_non_utf8_as_binary() {
    // A conflicted file whose bytes aren't valid UTF-8 (but contain no NUL,
    // so git still line-merges it) must come back as binary with empty
    // content — lossy-decoding would corrupt it on write-back.
    let repo = conflict_repo(
        "cf-latin1",
        b"base \xff\xfe",
        b"ours \xff\xfe",
        b"theirs \xff\xfe",
    );
    // Sanity: git left a real conflict on a non-UTF-8 file.
    let content = conflict_file(repo.path(), "f.txt", ConflictStage::Unmerged).unwrap();
    assert!(
        content.binary,
        "non-UTF-8 conflict should classify as binary"
    );
    assert!(content.content.is_empty());
}

#[test]
fn conflict_stage_maps_the_optional_resolved_flag() {
    assert_eq!(ConflictStage::from_resolved(None), ConflictStage::Unmerged);
    assert_eq!(
        ConflictStage::from_resolved(Some(false)),
        ConflictStage::Unmerged
    );
    assert_eq!(
        ConflictStage::from_resolved(Some(true)),
        ConflictStage::Resolved
    );
}

#[test]
fn operation_status_reports_unmerged_for_stash_apply_conflicts() {
    let repo = TempRepo::new("op-stash-unmerged");
    repo.init();
    std::fs::write(repo.0.join("doc.txt"), b"top\nbase\nbottom\n").unwrap();
    std::fs::write(repo.0.join("notes.txt"), b"v1\n").unwrap();
    repo.git(&["add", "."]);
    repo.git(&["commit", "-qm", "base"]);

    // Stash edits to both files.
    std::fs::write(repo.0.join("doc.txt"), b"top\nstashed\nbottom\n").unwrap();
    std::fs::write(repo.0.join("notes.txt"), b"stashed-notes\n").unwrap();
    let stashed = repo.git(&["stash", "push", "-m", "wip"]);
    assert!(stashed.status.success(), "stash push should succeed");

    // Advance HEAD so applying the stash creates both UU (doc.txt) and DU (notes.txt).
    std::fs::write(repo.0.join("doc.txt"), b"top\nhead\nbottom\n").unwrap();
    repo.git(&["rm", "-q", "notes.txt"]);
    repo.git(&["commit", "-qam", "diverge"]);

    let applied = repo.git(&["stash", "apply"]);
    assert!(!applied.status.success(), "stash apply should conflict");

    let status = operation_status(repo.path()).unwrap();
    assert_eq!(status.kind, OperationKind::Unmerged);
    assert!(!status.can_skip);
    assert_eq!(status.advisory, crate::git::types::OperationAdvisory::None);
    assert_eq!(status.conflicts.len(), 2);

    let doc = status
        .conflicts
        .iter()
        .find(|c| c.path == "doc.txt")
        .expect("doc.txt conflicted");
    assert_eq!(doc.kind, ConflictKind::Text);

    let notes = status
        .conflicts
        .iter()
        .find(|c| c.path == "notes.txt")
        .expect("notes.txt conflicted");
    assert_eq!(notes.kind, ConflictKind::Deleted);
    assert_eq!(notes.deleted_side, "ours");

    // Staging both resolutions clears index conflicts and returns to None.
    std::fs::write(repo.0.join("doc.txt"), b"top\nresolved\nbottom\n").unwrap();
    repo.git(&["add", "doc.txt"]);
    repo.git(&["rm", "-f", "notes.txt"]);
    let after = operation_status(repo.path()).unwrap();
    assert_eq!(after.kind, OperationKind::None);
    assert!(after.conflicts.is_empty());
}

#[test]
fn operation_status_keeps_git_am_advisory_read_only_when_conflicted() {
    let repo = TempRepo::new("op-am-advisory");
    repo.init();
    std::fs::write(repo.0.join("a.txt"), b"line1\nbase\nline3\n").unwrap();
    repo.git(&["add", "a.txt"]);
    repo.git(&["commit", "-qm", "base"]);

    // Create a patch on a side branch, then diverge main so `git am -3` conflicts.
    repo.git(&["checkout", "-q", "-b", "patch-branch"]);
    std::fs::write(repo.0.join("a.txt"), b"line1\npatch\nline3\n").unwrap();
    repo.git(&["commit", "-qam", "patch"]);
    let patch_out = repo.git(&["format-patch", "-1", "--stdout", "HEAD"]);
    assert!(patch_out.status.success());
    let patch_path = repo.0.join("0001.patch");
    std::fs::write(&patch_path, &patch_out.stdout).unwrap();

    repo.git(&["checkout", "-q", "main"]);
    std::fs::write(repo.0.join("a.txt"), b"line1\nmain\nline3\n").unwrap();
    repo.git(&["commit", "-qam", "main"]);

    let am = repo.git(&["am", "-3", patch_path.to_str().unwrap()]);
    assert!(!am.status.success(), "git am -3 should stop on conflict");

    let status = operation_status(repo.path()).unwrap();
    assert_eq!(status.kind, OperationKind::None);
    assert_eq!(
        status.advisory,
        crate::git::types::OperationAdvisory::ApplyMailbox
    );
    assert!(status.conflicts.is_empty());
}
