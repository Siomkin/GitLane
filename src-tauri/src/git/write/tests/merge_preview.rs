//! Merge dry run: clean, text, binary and modify/delete outcomes, the state it
//! must leave alone, operand checks, and the cache.

use super::super::merge_preview::{MAX_PREVIEW_FILES, cached, preview_merge_conflicts};
use super::support::*;

/// Both sides rewrite `a`, so an unconfigured dry run reports one conflict.
fn conflicting(tag: &str) -> TempRepo {
    diverged(tag, &[("a", b"1\n")], &[("a", b"m\n")], &[("a", b"f\n")])
}

/// `main` and `feature` diverge from one commit holding `base`.
fn diverged(
    tag: &str,
    base: &[(&str, &[u8])],
    main: &[(&str, &[u8])],
    feature: &[(&str, &[u8])],
) -> TempRepo {
    let dir = TempRepo::new(tag);
    let repo = git2_init_configured(&dir.0, "main", "Test", "test@example.com");
    git2_commit_files(&repo, base, "base");
    dir.git_ok(&["checkout", "-q", "-b", "feature"]);
    commit(&dir, feature);
    dir.git_ok(&["checkout", "-q", "main"]);
    commit(&dir, main);
    dir
}

fn commit(dir: &TempRepo, files: &[(&str, &[u8])]) {
    for (path, bytes) in files {
        std::fs::write(dir.0.join(path), bytes).unwrap();
    }
    dir.git_ok(&["add", "-A"]);
    dir.git_ok(&["commit", "-q", "-m", "side"]);
}

fn files(preview: &crate::git::types::MergeConflictPreview) -> Vec<(&str, usize)> {
    preview
        .conflicts
        .iter()
        .map(|file| (file.path.as_str(), file.regions))
        .collect()
}

#[test]
fn a_clean_merge_reports_no_conflicts_and_how_far_behind_ours_is() {
    let dir = diverged(
        "merge-preview-clean",
        &[("a", b"a\n")],
        &[("main", b"m\n")],
        &[("feature", b"f\n")],
    );
    let preview = preview_merge_conflicts(dir.path(), "main", "feature").unwrap();
    assert!(preview.available);
    assert!(preview.conflicts.is_empty());
    assert_eq!(preview.behind_count, 1);
    assert_eq!(preview.ours_oid, rev_parse(&dir, "main"));
    assert_eq!(preview.theirs_oid, rev_parse(&dir, "feature"));
}

#[test]
fn conflicts_list_regions_and_leave_the_repository_untouched() {
    // The committed marker line must not be counted as a region.
    let dir = diverged(
        "merge-preview-text",
        &[
            ("a", b"1\n2\n3\n4\n5\n6\n7\n8\n9\n<<<<<<< docs\n"),
            ("b", b"1\n"),
        ],
        &[
            ("a", b"m\n2\n3\n4\n5\n6\n7\n8\nm\n<<<<<<< docs\n"),
            ("b", b"m\n"),
        ],
        &[
            ("a", b"f\n2\n3\n4\n5\n6\n7\n8\nf\n<<<<<<< docs\n"),
            ("b", b"f\n"),
        ],
    );
    std::fs::write(dir.0.join("b"), "uncommitted\n").unwrap();
    let head = rev_parse(&dir, "HEAD");
    let index = std::fs::read(dir.0.join(".git/index")).unwrap();

    let preview = preview_merge_conflicts(dir.path(), "main", "feature").unwrap();

    assert_eq!(files(&preview), [("a", 2), ("b", 1)]);
    assert!(!preview.truncated);
    assert_eq!(rev_parse(&dir, "HEAD"), head);
    assert_eq!(std::fs::read(dir.0.join(".git/index")).unwrap(), index);
    assert_eq!(
        std::fs::read_to_string(dir.0.join("b")).unwrap(),
        "uncommitted\n"
    );
    assert!(!dir.0.join(".git/MERGE_HEAD").exists());
}

#[test]
fn a_custom_marker_size_still_counts() {
    let dir = diverged(
        "merge-preview-marker-size",
        &[
            ("a", b"1\n"),
            (".gitattributes", b"a conflict-marker-size=12\n"),
        ],
        &[("a", b"m\n")],
        &[("a", b"f\n")],
    );
    let preview = preview_merge_conflicts(dir.path(), "main", "feature").unwrap();
    assert_eq!(files(&preview), [("a", 1)]);
}

#[test]
fn binary_and_modify_delete_conflicts_have_no_text_regions() {
    let dir = diverged(
        "merge-preview-non-text",
        &[("bin", b"\0base"), ("gone", b"1\n")],
        &[("bin", b"\0main"), ("gone", b"m\n")],
        &[("bin", b"\0feature"), ("gone", b"1\n")],
    );
    dir.git_ok(&["checkout", "-q", "feature"]);
    dir.git_ok(&["rm", "-q", "gone"]);
    dir.git_ok(&["commit", "-q", "-m", "delete"]);
    let preview = preview_merge_conflicts(dir.path(), "main", "feature").unwrap();
    assert_eq!(files(&preview), [("bin", 0), ("gone", 0)]);
}

#[test]
fn a_merge_git_refuses_is_unavailable_rather_than_clean() {
    let dir = diverged(
        "merge-preview-unrelated",
        &[("a", b"1\n")],
        &[("a", b"m\n")],
        &[("a", b"f\n")],
    );
    dir.git_ok(&["checkout", "-q", "--orphan", "other"]);
    dir.git_ok(&["commit", "-q", "-m", "unrelated"]);
    let preview = preview_merge_conflicts(dir.path(), "main", "other").unwrap();
    assert!(!preview.available);
}

#[test]
fn flag_like_and_unknown_revisions_are_rejected() {
    let (dir, _) = repo_with_base_commit("merge-preview-operands");
    assert!(preview_merge_conflicts(dir.path(), "--upload-pack=x", "main").is_err());
    assert!(preview_merge_conflicts(dir.path(), "main", "-x").is_err());
    assert!(preview_merge_conflicts(dir.path(), "main", "missing").is_err());
}

#[test]
fn a_finished_preview_is_cached_by_its_tips() {
    let dir = diverged(
        "merge-preview-cache",
        &[("a", b"1\n")],
        &[("a", b"m\n")],
        &[("a", b"f\n")],
    );
    let gitdir = git2::Repository::open(&dir.0).unwrap();
    let key = (
        gitdir.path().to_string_lossy().into_owned(),
        rev_parse(&dir, "main"),
        rev_parse(&dir, "feature"),
    );
    assert!(cached(&key).is_none());
    preview_merge_conflicts(dir.path(), "main", "feature").unwrap();
    assert_eq!(files(&cached(&key).unwrap()), [("a", 1)]);
}

#[test]
fn the_file_list_is_capped_and_says_so() {
    let names: Vec<String> = (0..=MAX_PREVIEW_FILES)
        .map(|i| format!("f{i:03}"))
        .collect();
    let side = |body: &'static [u8]| -> Vec<(&str, &[u8])> {
        names.iter().map(|name| (name.as_str(), body)).collect()
    };
    let dir = diverged(
        "merge-preview-cap",
        &side(b"1\n"),
        &side(b"m\n"),
        &side(b"f\n"),
    );
    let preview = preview_merge_conflicts(dir.path(), "main", "feature").unwrap();
    assert_eq!(preview.conflicts.len(), MAX_PREVIEW_FILES);
    assert!(preview.truncated);
}

#[test]
fn the_target_branch_supplies_the_merge_attributes() {
    let dir = diverged(
        "merge-preview-attributes",
        &[("a", b"1\n")],
        &[("a", b"m\n"), (".gitattributes", b"a merge=union\n")],
        &[("a", b"f\n")],
    );
    // The worktree has no `.gitattributes` now, but merging into `main` will.
    dir.git_ok(&["checkout", "-q", "feature"]);
    let preview = preview_merge_conflicts(dir.path(), "main", "feature").unwrap();
    // Git before 2.41 cannot read them from a commit and must say so.
    assert!(!preview.available || preview.conflicts.is_empty());
}

#[test]
fn a_custom_merge_driver_is_never_run() {
    let dir = conflicting("merge-preview-driver");
    dir.git_ok(&[
        "config",
        "merge.regen.driver",
        "echo ran > driver-ran; exit 1",
    ]);
    std::fs::write(dir.0.join(".git/info/attributes"), "a merge=regen\n").unwrap();
    let preview = preview_merge_conflicts(dir.path(), "main", "feature").unwrap();
    assert!(!preview.available);
    assert!(!dir.0.join("driver-ran").exists());
}

#[test]
fn a_strategy_configured_for_the_target_makes_the_preview_unavailable() {
    let dir = conflicting("merge-preview-options");
    let available = || {
        preview_merge_conflicts(dir.path(), "main", "feature")
            .unwrap()
            .available
    };
    dir.git_ok(&["config", "branch.main.mergeOptions", "--no-ff"]);
    dir.git_ok(&["config", "branch.feature.mergeOptions", "-X ours"]);
    assert!(available());
    // The answer above is cached; the new config must still win.
    dir.git_ok(&["config", "branch.main.mergeOptions", "--no-ff -X ours"]);
    assert!(!available());
}

#[test]
fn a_partial_clone_is_not_completed_over_the_network() {
    let source = conflicting("merge-preview-partial-source");
    source.git_ok(&["config", "uploadpack.allowFilter", "true"]);
    let clone = TempRepo::new("merge-preview-partial-clone");
    let url = format!("file://{}", source.path());
    clone.git_ok(&["init", "-q"]);
    clone.git_ok(&["remote", "add", "origin", &url]);
    clone.git_ok(&["fetch", "-q", "--filter=blob:none", "origin"]);
    let preview = preview_merge_conflicts(clone.path(), "origin/main", "origin/feature").unwrap();
    assert!(!preview.available);
    let odb = git2::Repository::open(&clone.0).unwrap();
    let main = odb.revparse_single("origin/main").unwrap();
    let blob = main.peel_to_tree().unwrap().get_name("a").unwrap().id();
    assert!(odb.find_blob(blob).is_err(), "the blob was downloaded");
}
