//! Every way a captured worktree can stop being usable, as the user sees it.
//! `create_branch_in_worktree` runs all the shared lookups in order.

use super::super::support::*;
use crate::git::write::error::WriteError;

fn refusal(repo: &str, worktree: &str, oid: &str) -> WriteError {
    create_branch_in_worktree(repo, worktree, "topic/refused", oid)
        .expect_err("a worktree that moved must be refused")
}

fn assert_stale(error: &WriteError, message: &str) {
    assert!(matches!(error, WriteError::StaleLease(_)), "{error:?}");
    assert_eq!(error.to_string(), message);
}

#[test]
fn a_captured_worktree_that_moved_is_refused_as_stale() {
    let (repo, linked) = repo_with_feature_worktree("lookup-moved");
    let oid = rev_parse(&repo, "feature");

    let elsewhere = format!("{}-elsewhere", linked.as_str());
    assert_stale(
        &refusal(repo.path(), &elsewhere, &oid),
        &format!("No worktree is registered at {elsewhere} anymore. Refresh and try again."),
    );
    assert_stale(
        &refusal(repo.path(), linked.as_str(), &oid),
        "The worktree is no longer detached; it has feature checked out. Refresh and try again.",
    );

    git_ok_at(&linked.0, &["checkout", "-q", "--detach"]);
    git_ok_at(&linked.0, &["commit", "-q", "--allow-empty", "-m", "moved"]);
    assert_stale(
        &refusal(repo.path(), linked.as_str(), &oid),
        "The worktree's HEAD changed. Refresh and try again.",
    );

    // Git's own spelling, as the app sends it: a deleted path can't be resolved
    // through a symlinked temp directory.
    let listed = linked.0.canonicalize().unwrap();
    std::fs::remove_dir_all(&linked.0).unwrap();
    assert_stale(
        &refusal(repo.path(), listed.to_str().unwrap(), &oid),
        "The worktree's directory is missing. Refresh and try again.",
    );
}

#[test]
fn a_bare_repository_is_refused_but_is_not_stale() {
    let repo = TempRepo::new("lookup-bare");
    repo.git_ok(&["init", "-q", "--bare"]);

    let error = refusal(repo.path(), repo.path(), &"0".repeat(40));
    assert!(matches!(error, WriteError::Git(_)), "{error:?}");
    assert_eq!(error.to_string(), "A bare repository has no working tree.");
}
