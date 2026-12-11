//! The `CommandError` each GitLane-authored write failure reaches the frontend
//! as. These pin kind, code and message so moving a producer from a `String`
//! error to a typed one cannot change what crosses IPC.

use super::support::*;
use crate::git::types::{CommandError, CommandErrorKind};

fn to_command_error(error: impl Into<CommandError>) -> CommandError {
    error.into()
}

fn assert_error(error: &CommandError, kind: CommandErrorKind, code: Option<&str>, message: &str) {
    assert_eq!(error.kind, kind, "kind of {error:?}");
    assert_eq!(error.code.as_deref(), code, "code of {error:?}");
    assert_eq!(error.message, message, "message of {error:?}");
    assert_eq!(error.detail, None, "detail of {error:?}");
    assert_eq!(error.hook, None, "hook of {error:?}");
}

#[test]
fn a_discard_after_the_file_drifted_is_a_stale_lease() {
    let repo = repo_with_file("pin-discard-drift", "target.txt", b"base\n");
    std::fs::write(repo.0.join("target.txt"), b"edit\n").unwrap();
    let preview = preview_discard_file(repo.path(), "target.txt", None, IndexSide::Unstaged)
        .expect("preview");
    std::fs::write(repo.0.join("target.txt"), b"later edit\n").unwrap();

    let error = discard_file(
        repo.path(),
        "target.txt",
        None,
        IndexSide::Unstaged,
        &preview.expected_state,
    )
    .expect_err("a drifted file must not be discarded");

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "Changes to target.txt changed after the confirmation opened. Refresh and try again.",
    );
}

#[test]
fn a_discard_whose_recapture_fails_outright_keeps_the_cause() {
    let repo = repo_with_file("pin-discard-recapture", "target.txt", b"base\n");
    std::fs::write(repo.0.join("target.txt"), b"edit\n").unwrap();
    let preview = preview_discard_file(repo.path(), "target.txt", None, IndexSide::Unstaged)
        .expect("preview");
    // Swap `.git` for a broken gitfile rather than removing it: `discover` stops
    // at an unreadable `.git` here instead of walking up to whatever repository
    // the temp directory happens to sit in.
    let git_dir = repo.0.join(".git");
    let moved = repo.0.join(".git-moved");
    set_discard_capture_test_hook(move || {
        std::fs::rename(&git_dir, moved).unwrap();
        std::fs::write(&git_dir, b"not a gitfile\n").unwrap();
    });

    let error = discard_file(
        repo.path(),
        "target.txt",
        None,
        IndexSide::Unstaged,
        &preview.expected_state,
    )
    .expect_err("a recapture that cannot open the repository must not discard");
    std::fs::remove_file(repo.0.join(".git")).unwrap();
    std::fs::rename(repo.0.join(".git-moved"), repo.0.join(".git")).unwrap();

    let error = to_command_error(error);
    assert_eq!(error.kind, CommandErrorKind::Git, "kind of {error:?}");
    assert!(
        error
            .message
            .starts_with("Could not re-check target.txt, so it was not discarded. "),
        "message of {error:?}"
    );
    assert_eq!(std::fs::read(repo.0.join("target.txt")).unwrap(), b"edit\n");
}

// The preview command gets these straight from the capture, with no
// re-wording in `discard_file`, so each producer's kind is pinned here.
#[test]
fn a_preview_racing_a_content_change_is_a_stale_lease() {
    let repo = repo_with_file("pin-preview-race", "target.txt", b"base\n");
    std::fs::write(repo.0.join("target.txt"), b"edit\n").unwrap();
    let hook_path = repo.0.join("target.txt");
    set_discard_capture_test_hook(move || std::fs::write(hook_path, b"a longer edit\n").unwrap());

    let error = preview_discard_file(repo.path(), "target.txt", None, IndexSide::Unstaged)
        .expect_err("a change during capture must invalidate the preview");

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "Changes to target.txt changed while GitLane was inspecting them. Refresh and try again.",
    );
}

#[test]
fn a_preview_of_a_side_with_no_change_is_a_stale_lease() {
    let repo = repo_with_file("pin-preview-no-side", "target.txt", b"base\n");
    std::fs::write(repo.0.join("target.txt"), b"edit\n").unwrap();
    repo.git_ok(&["add", "target.txt"]);

    let error = preview_discard_file(repo.path(), "target.txt", None, IndexSide::Unstaged)
        .expect_err("a fully staged file has no unstaged change to discard");

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "The unstaged change for target.txt is no longer available. Refresh and try again.",
    );
}

#[test]
fn init_into_a_folder_that_has_a_repository_names_it() {
    let parent = TempRepo::new("pin-init-existing");
    std::fs::create_dir_all(parent.0.join("app/.git")).unwrap();
    let target = parent.0.join("app");

    let error = init(parent.path(), "app", "main", Readme::Skip, "")
        .expect_err("init into an existing repository must be refused");

    assert_error(
        &to_command_error(error),
        CommandErrorKind::Git,
        Some("alreadyARepository"),
        &format!("{} is already a Git repository.", target.to_string_lossy()),
    );
}

#[test]
fn init_in_place_on_an_openable_repository_names_it() {
    let (repo, _) = repo_with_base_commit("pin-init-in-place");

    let error = init_in_place(repo.path(), ExistingDotGit::Repair)
        .expect_err("an openable repository must be refused");

    assert_error(
        &to_command_error(error),
        CommandErrorKind::Git,
        Some("alreadyARepository"),
        &format!(
            "{} is already a Git repository — try Retry to open it.",
            repo.path()
        ),
    );
}

#[test]
fn init_in_place_rejects_an_already_initialized_directory() {
    let dir = TempRepo::new("init-in-place-existing-repo");
    dir.git_ok(&["init", "-q"]);

    let err = init_in_place(dir.path(), ExistingDotGit::Repair)
        .expect_err("already a repo must be rejected");
    assert!(
        err.to_string().contains("already a Git repository"),
        "{err}"
    );
    assert!(err.to_string().contains("try Retry"), "{err}");
}

#[test]
fn a_reset_of_a_branch_whose_tip_moved_is_a_stale_lease() {
    let (repo, base) = repo_with_base_commit("pin-reset-moved-tip");
    repo.git_ok(&["commit", "--allow-empty", "-m", "later"]);
    let tip = rev_parse(&repo, "HEAD");

    let request = ResetRequest::parse(
        Some("main"),
        Some(&base),
        crate::git::types::ResetMode::Soft,
        None,
        None,
        None,
    )
    .expect("valid reset request");
    let error = reset_branch(repo.path(), &base, request)
        .expect_err("a moved branch tip must expire the lease");
    assert!(
        matches!(error, crate::git::write::error::WriteError::StaleLease(_)),
        "typed at the source, not recovered from text: {error:?}"
    );

    // The branch-tip lease lives in `head.rs`, so this pins it for every
    // write that guards on a previewed tip, not only reset.
    use crate::git::write::operands::short_oid;
    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        &format!(
            "refs/heads/main changed from {} to {}. Refresh and try again.",
            short_oid(&base),
            short_oid(&tip)
        ),
    );
}

#[test]
fn a_force_push_to_an_unsupported_destination_is_a_stale_lease() {
    let (repo, _) = repo_with_base_commit("pin-force-push-route");

    let error = crate::git::write::remotes::validate_force_push_route(
        repo.path(),
        "main",
        "origin",
        "refs/tags/v1",
        "token",
    )
    .expect_err("only branch destinations can be force-pushed");
    assert!(
        matches!(error, crate::git::write::error::WriteError::StaleLease(_)),
        "typed at the source, not recovered from text: {error:?}"
    );

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "Unsupported force-push destination refs/tags/v1. Refresh and try again.",
    );
}

#[test]
fn a_hard_reset_after_the_index_changed_is_a_stale_lease() {
    let (repo, base) = repo_with_base_commit("pin-hard-reset-drift");
    repo.git_ok(&["commit", "--allow-empty", "-m", "later"]);
    let source = rev_parse(&repo, "HEAD");
    let preview = preview_reset(
        repo.path(),
        &base,
        crate::git::types::ResetMode::Hard,
        "HEAD",
    )
    .expect("preview");
    std::fs::write(repo.0.join("staged.txt"), b"new\n").unwrap();
    repo.git_ok(&["add", "staged.txt"]);

    let request = ResetRequest::parse(
        Some("main"),
        Some(&source),
        crate::git::types::ResetMode::Hard,
        preview.expected_state.as_deref(),
        preview.expected_head_branch.as_deref(),
        preview.expected_head_oid.as_deref(),
    )
    .expect("valid reset request");
    let error = reset_branch(repo.path(), &base, request)
        .expect_err("index drift must expire the hard-reset lease");
    assert!(
        matches!(error, crate::git::write::error::WriteError::StaleLease(_)),
        "typed at the source, not recovered from text: {error:?}"
    );

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "The repository changed after this confirmation opened. Refresh and try again.",
    );
}

#[test]
fn a_worktree_removal_with_a_foreign_lease_is_a_stale_lease() {
    let (repo, _) = repo_with_base_commit("pin-worktree-removal");

    let error = crate::git::write::worktree_removal_lease::validate_removal_lease(
        repo.path(),
        repo.path(),
        "not-a-v1-lease",
    )
    .err()
    .expect("a lease this build did not issue must be refused");
    assert!(
        matches!(error, crate::git::write::error::WriteError::StaleLease(_)),
        "typed at the source, not recovered from text: {error:?}"
    );

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "The worktree changed after this confirmation opened. Refresh and try again.",
    );
}

#[test]
fn a_discard_all_after_the_tree_changed_is_a_stale_lease() {
    let repo = repo_with_file("pin-discard-all-drift", "target.txt", b"base\n");
    std::fs::write(repo.0.join("target.txt"), b"edit\n").unwrap();
    let preview = preview_discard_all(repo.path()).expect("preview");
    std::fs::write(repo.0.join("target.txt"), b"later edit\n").unwrap();

    let error = discard_all(
        repo.path(),
        &preview.expected_state,
        preview.expected_head_branch.as_deref(),
        preview.expected_head_oid.as_deref(),
    )
    .expect_err("a drifted tree must not be discarded");
    assert!(
        matches!(error, crate::git::write::error::WriteError::StaleLease(_)),
        "typed at the source, not recovered from text: {error:?}"
    );

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "The working tree changed after this confirmation opened. Refresh and try again.",
    );
}

#[test]
fn a_reset_to_a_ref_name_instead_of_an_oid_is_a_stale_lease() {
    let (repo, base) = repo_with_base_commit("pin-reset-ref-name");

    let request = ResetRequest::parse(
        Some("main"),
        Some(&base),
        crate::git::types::ResetMode::Soft,
        None,
        None,
        None,
    )
    .expect("valid reset request");
    let error = reset_branch(repo.path(), "main", request)
        .expect_err("a ref name must not stand in for the previewed commit");
    assert!(
        matches!(error, crate::git::write::error::WriteError::StaleLease(_)),
        "typed at the source, not recovered from text: {error:?}"
    );

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "Expected an exact commit id, but got \"main\". Refresh and try again.",
    );
}

#[test]
fn a_delete_of_a_branch_ref_that_is_symbolic_is_a_stale_lease() {
    let (repo, head) = repo_with_base_commit("pin-delete-symbolic");
    repo.git_ok(&["branch", "feature", &head]);
    repo.git_ok(&["symbolic-ref", "refs/heads/alias", "refs/heads/feature"]);

    let error = delete_branch(
        repo.path(),
        "alias",
        &head,
        crate::git::write::branches::BranchDeleteMode::Force,
    )
    .expect_err("a symbolic branch ref must not be deleted through its target");
    assert!(
        matches!(error, crate::git::write::error::WriteError::StaleLease(_)),
        "typed at the source, not recovered from text: {error:?}"
    );

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "refs/heads/alias became a symbolic ref. Refresh and try again.",
    );
}

#[test]
fn staging_a_hunk_the_diff_no_longer_has_is_a_stale_lease() {
    let repo = repo_with_file("pin-stale-hunk", "target.txt", b"base\n");
    std::fs::write(repo.0.join("target.txt"), b"edit\n").unwrap();

    let error = apply_hunk(
        repo.path(),
        "target.txt",
        IndexSide::Unstaged,
        5,
        "@@ -1 +1 @@",
        "-base\n+edit\n",
    )
    .expect_err("a hunk the current diff does not have must not be staged");
    assert!(
        matches!(error, crate::git::write::error::WriteError::StaleLease(_)),
        "typed at the source, not recovered from text: {error:?}"
    );

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "That hunk is no longer available. Refresh and try again.",
    );
}
