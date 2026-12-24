//! Stale leases outside the discard, reset and staging flows: each is typed
//! where it is raised, so rewording one cannot change its kind.

use super::super::support::*;
use super::{assert_error, to_command_error};
use crate::git::types::CommandErrorKind;
use crate::git::write::error::WriteError;

fn assert_typed_stale(error: WriteError, message: &str) {
    assert!(
        matches!(error, WriteError::StaleLease(_)),
        "typed at the source, not recovered from text: {error:?}"
    );
    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        message,
    );
}

#[test]
fn a_branch_created_in_a_worktree_that_is_gone_is_a_stale_lease() {
    let (repo, head) = repo_with_base_commit("pin-worktree-gone");
    let gone = format!("{}-gone", repo.path());

    let error = create_branch_in_worktree(repo.path(), &gone, "topic", &head)
        .expect_err("an unregistered worktree must be refused");
    assert_typed_stale(
        error,
        &format!("No worktree is registered at {gone} anymore. Refresh and try again."),
    );
}

#[test]
fn a_rebase_in_a_worktree_that_is_gone_is_a_stale_lease() {
    let (repo, head) = repo_with_base_commit("pin-rebase-gone");
    repo.git_ok(&["branch", "feature", &head]);
    let gone = format!("{}-gone", repo.path());

    let error = rebase(repo.path(), "feature", &head, &head, Some(&gone))
        .expect_err("a rebase must not fall through to another worktree");
    assert_typed_stale(
        error,
        &format!("No worktree is registered at {gone} anymore. Refresh and try again."),
    );
}

#[test]
fn finishing_or_aborting_a_carry_that_ended_is_a_stale_lease() {
    let (repo, _) = repo_with_base_commit("pin-carry-ended");
    let carry = crate::git::types::OperationKind::Carry;
    let captured = crate::git::types::CapturedIdentity::NotCaptured;

    for error in [
        continue_operation(repo.path(), carry, None, None, &captured),
        abort_operation(repo.path(), carry),
    ] {
        assert_typed_stale(
            error.expect_err("there is no carry to act on"),
            "This carry operation is no longer active. Refresh and try again.",
        );
    }
}

#[test]
fn a_write_pinned_to_another_identity_is_a_stale_lease() {
    let (repo, _) = repo_with_base_commit("pin-identity");

    let error = crate::git::write::identity::pinned_author_args(
        repo.path(),
        Some("Someone Else"),
        Some("else@example.test"),
        &crate::git::types::CapturedIdentity::NotCaptured,
    )
    .expect_err("the repository names a different person");
    assert_typed_stale(
        error,
        "The repository identity changed before this operation. Refresh and try again.",
    );
}

#[test]
fn a_branch_delete_without_a_full_oid_is_a_stale_lease() {
    let (repo, head) = repo_with_base_commit("pin-delete-short-oid");
    repo.git_ok(&["branch", "feature", &head]);

    let error = delete_branch(
        repo.path(),
        "feature",
        &head[..12],
        crate::git::write::branches::BranchDeleteMode::Force,
    )
    .expect_err("an abbreviated oid must not stand in for the previewed tip");
    assert_typed_stale(
        error,
        "The expected branch oid is not a canonical full object id. Refresh and try again.",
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
        matches!(error, WriteError::StaleLease(_)),
        "typed at the source, not recovered from text: {error:?}"
    );

    assert_error(
        &to_command_error(error),
        CommandErrorKind::StaleLease,
        None,
        "refs/heads/alias became a symbolic ref. Refresh and try again.",
    );
}
