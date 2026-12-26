//! Hunk-level staging: the diff args it must match, the context it tolerates,
//! and the stale headers and bodies it rejects.

use super::super::support::*;

#[test]
fn apply_hunk_stages_one_unstaged_hunk_with_unusual_path() {
    let repo = TempRepo::new("stage-hunk-unusual-path");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    let file = "space ü #.txt";
    std::fs::write(
        repo.0.join(file),
        "one\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\ntwelve\n",
    )
    .unwrap();
    repo.git_ok(&["add", file]);
    repo.git_ok(&["commit", "-q", "-m", "initial"]);
    std::fs::write(
        repo.0.join(file),
        "ONE\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\nTWELVE\n",
    )
    .unwrap();

    apply_hunk(
        repo.path(),
        file,
        IndexSide::Unstaged,
        0,
        "@@ -1,4 +1,4 @@",
        "-one\n+ONE\n 2\n 3\n 4",
    )
    .expect("stage first hunk");

    let cached = repo.git(&["diff", "--cached", "--", file]);
    let cached_text = String::from_utf8_lossy(&cached.stdout);
    assert!(cached_text.contains("+ONE"));
    assert!(!cached_text.contains("+TWELVE"));
    let unstaged = repo.git(&["diff", "--", file]);
    let unstaged_text = String::from_utf8_lossy(&unstaged.stdout);
    assert!(!unstaged_text.contains("+ONE"));
    assert!(unstaged_text.contains("+TWELVE"));
}

#[test]
fn apply_patch_diff_args_match_rendered_diff_defaults() {
    assert_eq!(
        patch_diff_args(IndexSide::Unstaged, "file.txt"),
        vec![
            "-c",
            "diff.suppressBlankEmpty=false",
            "--literal-pathspecs",
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--no-indent-heuristic",
            "--diff-algorithm=myers",
            "--unified=3",
            "--inter-hunk-context=0",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            "--",
            "file.txt",
        ]
    );
    assert_eq!(
        patch_diff_args(IndexSide::Staged, "file.txt"),
        vec![
            "-c",
            "diff.suppressBlankEmpty=false",
            "--literal-pathspecs",
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--no-indent-heuristic",
            "--diff-algorithm=myers",
            "--unified=3",
            "--inter-hunk-context=0",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            "--cached",
            "--",
            "file.txt",
        ]
    );
}

#[test]
fn apply_hunk_allows_different_function_context_text() {
    let repo = TempRepo::new("hunk-function-context");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    std::fs::write(repo.0.join("file.txt"), "one\ntwo\nthree\nfour\n").unwrap();
    repo.git_ok(&["add", "file.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "initial"]);
    std::fs::write(repo.0.join("file.txt"), "ONE\ntwo\nthree\nfour\n").unwrap();

    apply_hunk(
        repo.path(),
        "file.txt",
        IndexSide::Unstaged,
        0,
        "@@ -1,4 +1,4 @@ different context",
        "-one\n+ONE\n two\n three\n four",
    )
    .expect("stage hunk");

    let cached = repo.git(&["diff", "--cached", "--", "file.txt"]);
    assert!(String::from_utf8_lossy(&cached.stdout).contains("+ONE"));
}

#[test]
fn apply_hunk_unstages_one_staged_hunk() {
    let repo = TempRepo::new("unstage-hunk");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    std::fs::write(
        repo.0.join("file.txt"),
        "one\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\ntwelve\n",
    )
    .unwrap();
    repo.git_ok(&["add", "file.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "initial"]);
    std::fs::write(
        repo.0.join("file.txt"),
        "ONE\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\nTWELVE\n",
    )
    .unwrap();
    repo.git_ok(&["add", "file.txt"]);

    apply_hunk(
        repo.path(),
        "file.txt",
        IndexSide::Staged,
        0,
        "@@ -1,4 +1,4 @@",
        "-one\n+ONE\n 2\n 3\n 4",
    )
    .expect("unstage first hunk");

    let cached = repo.git(&["diff", "--cached", "--", "file.txt"]);
    let cached_text = String::from_utf8_lossy(&cached.stdout);
    assert!(!cached_text.contains("+ONE"));
    assert!(cached_text.contains("+TWELVE"));
    let unstaged = repo.git(&["diff", "--", "file.txt"]);
    let unstaged_text = String::from_utf8_lossy(&unstaged.stdout);
    assert!(unstaged_text.contains("+ONE"));
}

#[test]
fn apply_hunk_stages_deleted_file_hunk() {
    let repo = TempRepo::new("stage-deleted-hunk");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    std::fs::write(repo.0.join("gone.txt"), "one\ntwo\nthree\n").unwrap();
    repo.git_ok(&["add", "gone.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "initial"]);
    std::fs::remove_file(repo.0.join("gone.txt")).unwrap();

    apply_hunk(
        repo.path(),
        "gone.txt",
        IndexSide::Unstaged,
        0,
        "@@ -1,3 +0,0 @@",
        "-one\n-two\n-three",
    )
    .expect("stage deletion hunk");

    let status = repo.git(&["diff", "--cached", "--name-status", "--", "gone.txt"]);
    assert_eq!(
        String::from_utf8_lossy(&status.stdout).trim(),
        "D\tgone.txt"
    );
}

#[cfg(not(windows))]
#[test]
fn hunk_staging_uses_the_literal_file_not_a_pathspec_match() {
    let magic = ":(glob)z*";
    let repo = TempRepo::new("hunk-pathspec-magic");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join(magic), "base\n").unwrap();
    std::fs::write(repo.0.join("z-victim.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "-A"]);
    repo.git_ok(&["commit", "-q", "-m", "initial"]);
    std::fs::write(repo.0.join(magic), "changed\n").unwrap();
    std::fs::write(repo.0.join("z-victim.txt"), "changed\n").unwrap();

    apply_hunk(
        repo.path(),
        magic,
        IndexSide::Unstaged,
        0,
        "@@ -1 +1 @@",
        "-base\n+changed",
    )
    .expect("stage hunk in literal magic filename");

    let staged = repo.git(&["diff", "--cached", "--name-only"]);
    assert_eq!(String::from_utf8_lossy(&staged.stdout).trim(), magic);
    let unstaged = repo.git(&["diff", "--name-only"]);
    assert_eq!(
        String::from_utf8_lossy(&unstaged.stdout).trim(),
        "z-victim.txt"
    );
}

#[test]
fn apply_hunk_rejects_stale_hunk_header() {
    let repo = TempRepo::new("stale-hunk");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    std::fs::write(repo.0.join("file.txt"), "one\ntwo\n").unwrap();
    repo.git_ok(&["add", "file.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "initial"]);
    std::fs::write(repo.0.join("file.txt"), "ONE\ntwo\n").unwrap();

    let err = apply_hunk(
        repo.path(),
        "file.txt",
        IndexSide::Unstaged,
        0,
        "@@ -9,1 +9,1 @@",
        "",
    )
    .unwrap_err()
    .to_string();

    assert!(err.contains("changed on disk"));
}

#[test]
fn apply_hunk_rejects_stale_hunk_body() {
    let repo = TempRepo::new("stale-hunk-body");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    std::fs::write(repo.0.join("file.txt"), "one\ntwo\n").unwrap();
    repo.git_ok(&["add", "file.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "initial"]);
    std::fs::write(repo.0.join("file.txt"), "ONE\ntwo\n").unwrap();

    // Correct @@ range but a body the diff never produced (the file changed on
    // disk since it was displayed) → rejected before anything is staged.
    let err = apply_hunk(
        repo.path(),
        "file.txt",
        IndexSide::Unstaged,
        0,
        "@@ -1,2 +1,2 @@",
        "-stale\n+content\n two",
    )
    .unwrap_err()
    .to_string();

    assert!(err.contains("changed on disk"));
}

// The command layer converts the wire `staged` flag with `from_staged`; an
// inverted mapping would stage what the user meant to unstage.
#[test]
fn index_side_maps_the_wire_staged_flag() {
    assert_eq!(IndexSide::from_staged(true), IndexSide::Staged);
    assert_eq!(IndexSide::from_staged(false), IndexSide::Unstaged);
}

#[test]
fn apply_hunk_patch_surfaces_git_rejection() {
    let repo = TempRepo::new("reject-hunk-patch");
    repo.git_ok(&["init", "-q"]);

    let err = apply_hunk_patch(repo.path(), b"not a patch\n", IndexSide::Unstaged).unwrap_err();

    assert!(err.contains("No valid patches"), "{err}");
}

/// `file.txt` committed as twelve numbered lines, then rewritten to `edited`.
fn twelve_lines(tag: &str, edited: &str) -> TempRepo {
    let repo = TempRepo::new(tag);
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "core.autocrlf", "false"]);
    std::fs::write(
        repo.0.join("file.txt"),
        "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n",
    )
    .unwrap();
    repo.git_ok(&["add", "file.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "initial"]);
    std::fs::write(repo.0.join("file.txt"), edited).unwrap();
    repo
}

fn worktree(repo: &TempRepo) -> String {
    std::fs::read_to_string(repo.0.join("file.txt")).unwrap()
}

#[test]
fn discard_hunk_restores_only_that_hunk() {
    let repo = twelve_lines(
        "discard-hunk",
        "ONE\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\nTWELVE\n",
    );

    let (header, body) = ("@@ -9,4 +9,4 @@", " 9\n 10\n 11\n-12\n+TWELVE");
    discard_hunk(repo.path(), "file.txt", 1, header, body).expect("discard second hunk");

    assert_eq!(worktree(&repo), "ONE\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n");
    let cached = repo.git(&["diff", "--cached"]);
    assert!(cached.stdout.is_empty(), "the index must not change");
}

#[test]
fn discard_hunk_on_a_staged_line_goes_back_to_the_staged_version() {
    let staged = "STAGED\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n";
    let repo = twelve_lines("discard-hunk-staged", staged);
    repo.git_ok(&["add", "file.txt"]);
    std::fs::write(
        repo.0.join("file.txt"),
        staged.replace("STAGED", "EDITED AGAIN"),
    )
    .unwrap();

    let (header, body) = ("@@ -1,4 +1,4 @@", "-STAGED\n+EDITED AGAIN\n 2\n 3\n 4");
    discard_hunk(repo.path(), "file.txt", 0, header, body).expect("discard");

    assert_eq!(worktree(&repo), staged);
    let index = repo.git(&["show", ":file.txt"]);
    assert_eq!(String::from_utf8_lossy(&index.stdout), staged);
}

#[test]
fn discard_hunk_refuses_a_hunk_that_changed_since_it_was_shown() {
    let edited = "NEWER\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n";
    let repo = twelve_lines("discard-hunk-stale", edited);

    let err = discard_hunk(
        repo.path(),
        "file.txt",
        0,
        "@@ -1,4 +1,4 @@",
        "-1\n+SHOWN\n 2\n 3\n 4",
    )
    .expect_err("stale hunk");

    assert!(err.to_string().contains("changed on disk"), "{err}");
    assert_eq!(worktree(&repo), edited);
}

#[test]
fn discard_hunk_never_deletes_an_intent_to_add_file() {
    let repo = twelve_lines("discard-hunk-new", "1\n");
    std::fs::write(repo.0.join("new.txt"), "only copy\n").unwrap();
    repo.git_ok(&["add", "-N", "new.txt"]);

    discard_hunk(repo.path(), "new.txt", 0, "@@ -0,0 +1 @@", "+only copy").expect_err("new file");

    assert_eq!(
        std::fs::read_to_string(repo.0.join("new.txt")).unwrap(),
        "only copy\n"
    );
}
