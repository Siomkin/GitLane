//! Checking out unconfigured (`git-svn`-style), single-segment, narrow/negative
//! fetch-refspec, and unborn-HEAD remote-tracking refs.

use super::super::support::*;

#[test]
fn checkout_remote_branch_creates_non_tracking_branch_for_unconfigured_remote_ref() {
    let repo = TempRepo::new("checkout-unconfigured-git-svn-ref");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("base.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "base.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "base"]);
    let tip = rev_parse(&repo, "HEAD");
    // No `[remote "origin"]` section — matches `git-svn` repos.
    repo.git_ok(&["update-ref", "refs/remotes/origin/release", &tip]);

    checkout_remote_branch(repo.path(), "origin", "release")
        .expect("checkout unconfigured remote ref");

    assert_eq!(rev_parse(&repo, "HEAD"), tip);
    let head = repo.git(&["rev-parse", "--abbrev-ref", "HEAD"]);
    assert!(head.status.success());
    assert_eq!(String::from_utf8_lossy(&head.stdout).trim(), "release");
    let upstream = repo.git(&["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    assert!(
        !upstream.status.success(),
        "unconfigured remote ref must not set an upstream"
    );
}

#[test]
fn checkout_remote_branch_creates_non_tracking_branch_for_single_segment_ref() {
    let repo = TempRepo::new("checkout-single-segment-git-svn");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("base.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "base.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "base"]);
    let tip = rev_parse(&repo, "HEAD");
    repo.git_ok(&["update-ref", "refs/remotes/git-svn", &tip]);

    checkout_remote_branch(repo.path(), "", "git-svn").expect("checkout single-segment remote ref");

    assert_eq!(rev_parse(&repo, "HEAD"), tip);
    let head = repo.git(&["symbolic-ref", "HEAD"]);
    assert!(head.status.success());
    assert_eq!(
        String::from_utf8_lossy(&head.stdout).trim(),
        "refs/heads/git-svn"
    );
    let upstream = repo.git(&["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    assert!(
        !upstream.status.success(),
        "single-segment remote ref must not set an upstream"
    );
}

#[test]
fn checkout_remote_branch_falls_back_to_no_track_for_narrow_fetch_refspec() {
    let repo = TempRepo::new("checkout-narrow-fetch-refspec");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("base.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "base.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "base"]);
    let tip = rev_parse(&repo, "HEAD");
    repo.git_ok(&["remote", "add", "origin", "https://example.test/repo.git"]);
    repo.git_ok(&[
        "config",
        "remote.origin.fetch",
        "+refs/heads/main:refs/remotes/origin/main",
    ]);
    repo.git_ok(&["update-ref", "refs/remotes/origin/release", &tip]);

    checkout_remote_branch(repo.path(), "origin", "release")
        .expect("checkout unmapped remote ref with --no-track fallback");

    assert_eq!(rev_parse(&repo, "HEAD"), tip);
    let head = repo.git(&["rev-parse", "--abbrev-ref", "HEAD"]);
    assert!(head.status.success());
    assert_eq!(String::from_utf8_lossy(&head.stdout).trim(), "release");
    let upstream = repo.git(&["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    assert!(
        !upstream.status.success(),
        "narrow fetch refspec should fall back to --no-track"
    );
}

#[test]
fn checkout_remote_branch_falls_back_to_no_track_for_exact_negative_fetch_refspec() {
    let repo = TempRepo::new("checkout-negative-exact-refspec");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("base.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "base.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "base"]);
    let tip = rev_parse(&repo, "HEAD");
    repo.git_ok(&["remote", "add", "origin", "https://example.test/repo.git"]);
    repo.git_ok(&[
        "config",
        "--add",
        "remote.origin.fetch",
        "^refs/heads/release",
    ]);
    repo.git_ok(&["update-ref", "refs/remotes/origin/release", &tip]);

    checkout_remote_branch(repo.path(), "origin", "release")
        .expect("exact negative fetch refspec should fall back to --no-track");

    assert_eq!(rev_parse(&repo, "HEAD"), tip);
    assert_eq!(
        String::from_utf8_lossy(&repo.git(&["rev-parse", "--abbrev-ref", "HEAD"]).stdout).trim(),
        "release"
    );
    let upstream = repo.git(&["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    assert!(
        !upstream.status.success(),
        "exact negative fetch refspec must not set an upstream"
    );
}

#[test]
fn checkout_remote_branch_falls_back_to_no_track_for_wildcard_negative_fetch_refspec() {
    let repo = TempRepo::new("checkout-negative-wildcard-refspec");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("base.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "base.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "base"]);
    let tip = rev_parse(&repo, "HEAD");
    repo.git_ok(&["remote", "add", "origin", "https://example.test/repo.git"]);
    repo.git_ok(&[
        "config",
        "--add",
        "remote.origin.fetch",
        "^refs/heads/release/*",
    ]);
    repo.git_ok(&["update-ref", "refs/remotes/origin/release/v1", &tip]);
    repo.git_ok(&["update-ref", "refs/remotes/origin/feature", &tip]);

    checkout_remote_branch(repo.path(), "origin", "release/v1")
        .expect("wildcard negative fetch refspec should fall back to --no-track");

    assert_eq!(rev_parse(&repo, "HEAD"), tip);
    assert_eq!(
        String::from_utf8_lossy(&repo.git(&["rev-parse", "--abbrev-ref", "HEAD"]).stdout).trim(),
        "release/v1"
    );
    let excluded_upstream =
        repo.git(&["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    assert!(
        !excluded_upstream.status.success(),
        "wildcard-excluded remote ref must not set an upstream"
    );

    // An unexcluded branch on the same remote still tracks normally.
    checkout_remote_branch(repo.path(), "origin", "feature")
        .expect("unexcluded branch should still track");
    let tracked_upstream = repo.git(&["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    assert!(tracked_upstream.status.success());
    assert_eq!(
        String::from_utf8_lossy(&tracked_upstream.stdout).trim(),
        "origin/feature"
    );
}

#[test]
fn checkout_remote_branch_keeps_existing_local_matching_or_ahead_of_unconfigured_remote() {
    let repo = TempRepo::new("checkout-unconfigured-existing-local");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("base.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "base.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "base"]);
    let base = rev_parse(&repo, "HEAD");
    // Unconfigured remote ref at base.
    repo.git_ok(&["update-ref", "refs/remotes/origin/release", &base]);
    // Local branch `release` equal to remote ref.
    repo.git_ok(&["branch", "release", &base]);

    checkout_remote_branch(repo.path(), "origin", "release")
        .expect("checkout equal local branch for unconfigured remote");
    assert_eq!(rev_parse(&repo, "HEAD"), base);
    assert_eq!(
        String::from_utf8_lossy(&repo.git(&["rev-parse", "--abbrev-ref", "HEAD"]).stdout).trim(),
        "release"
    );

    // Advance local `release` ahead of `refs/remotes/origin/release` and switch back to `main`.
    std::fs::write(repo.0.join("local.txt"), "ahead\n").unwrap();
    repo.git_ok(&["add", "local.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "local ahead"]);
    let ahead_tip = rev_parse(&repo, "HEAD");
    repo.git_ok(&["checkout", "-q", "main"]);

    checkout_remote_branch(repo.path(), "origin", "release")
        .expect("checkout local-ahead branch for unconfigured remote");
    assert_eq!(rev_parse(&repo, "HEAD"), ahead_tip);
    assert_eq!(rev_parse(&repo, "refs/heads/release"), ahead_tip);
}

/// Create a repo with an unborn `HEAD` (`refs/heads/master`) and commit objects
/// reachable only from `refs/remotes/origin/*` (no `[remote "origin"]`), matching
/// a freshly-fetched `git-svn` clone.
fn unborn_head_git_svn_repo(name: &str) -> (TempRepo, String) {
    let repo = TempRepo::new(name);
    repo.git_ok(&["init", "-q", "-b", "master"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    // Build a valid tree + commit via plumbing without creating any local branch.
    let tree = String::from_utf8_lossy(&repo.git(&["write-tree"]).stdout)
        .trim()
        .to_string();
    let commit = repo.git(&["commit-tree", &tree, "-m", "svn r1"]);
    assert!(
        commit.status.success(),
        "commit-tree failed:\n{}",
        String::from_utf8_lossy(&commit.stderr)
    );
    let commit = String::from_utf8_lossy(&commit.stdout).trim().to_string();
    repo.git_ok(&["update-ref", "refs/remotes/origin/release", &commit]);
    repo.git_ok(&["update-ref", "refs/remotes/origin/master", &commit]);
    // Confirm HEAD is still unborn.
    assert!(
        !repo
            .git(&["rev-parse", "--verify", "HEAD"])
            .status
            .success()
    );
    (repo, commit)
}

#[test]
fn checkout_remote_branch_succeeds_from_unborn_head_different_branch_name() {
    let (repo, commit) = unborn_head_git_svn_repo("unborn-head-release");

    checkout_remote_branch(repo.path(), "origin", "release")
        .expect("checkout origin/release from unborn HEAD");

    assert_eq!(rev_parse(&repo, "HEAD"), commit);
    assert_eq!(rev_parse(&repo, "refs/heads/release"), commit);
    assert_eq!(
        String::from_utf8_lossy(&repo.git(&["rev-parse", "--abbrev-ref", "HEAD"]).stdout).trim(),
        "release"
    );
}

#[test]
fn checkout_remote_branch_succeeds_from_unborn_head_matching_branch_name() {
    let (repo, commit) = unborn_head_git_svn_repo("unborn-head-master");

    checkout_remote_branch(repo.path(), "origin", "master")
        .expect("checkout origin/master matching unborn HEAD");

    assert_eq!(rev_parse(&repo, "HEAD"), commit);
    assert_eq!(rev_parse(&repo, "refs/heads/master"), commit);
    assert_eq!(
        String::from_utf8_lossy(&repo.git(&["rev-parse", "--abbrev-ref", "HEAD"]).stdout).trim(),
        "master"
    );
}

#[test]
fn checkout_detached_remote_ref_succeeds_from_unborn_head() {
    let (repo, commit) = unborn_head_git_svn_repo("unborn-head-detached");

    checkout(
        repo.path(),
        "refs/remotes/origin/release",
        CheckoutMode::Detached,
    )
    .expect("detached checkout of remote ref from unborn HEAD");

    assert_eq!(rev_parse(&repo, "HEAD"), commit);
    assert!(repo.git(&["branch", "--show-current"]).stdout.is_empty());
    assert!(
        !repo
            .git(&["rev-parse", "--verify", "refs/heads/release"])
            .status
            .success(),
        "detached checkout must not create a local release branch"
    );
}

#[test]
fn checkout_remote_branch_tracks_custom_fetch_destination_prefix() {
    let repo = TempRepo::new("checkout-custom-fetch-dest");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("base.txt"), "base\n").unwrap();
    repo.git_ok(&["add", "base.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "base"]);
    let tip = rev_parse(&repo, "HEAD");
    repo.git_ok(&["remote", "add", "origin", "https://example.test/repo.git"]);
    repo.git_ok(&[
        "config",
        "remote.origin.fetch",
        "+refs/heads/*:refs/remotes/mirror/*",
    ]);
    repo.git_ok(&["update-ref", "refs/remotes/mirror/release", &tip]);

    checkout_remote_branch(repo.path(), "mirror", "release")
        .expect("custom fetch destination prefix should track configured remote");

    assert_eq!(rev_parse(&repo, "HEAD"), tip);
    assert_eq!(
        String::from_utf8_lossy(&repo.git(&["rev-parse", "--abbrev-ref", "HEAD"]).stdout).trim(),
        "release"
    );
    let upstream = repo.git(&["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    assert!(
        upstream.status.success(),
        "custom fetch destination should configure upstream tracking\nstderr:\n{}",
        String::from_utf8_lossy(&upstream.stderr),
    );
    assert_eq!(
        String::from_utf8_lossy(&upstream.stdout).trim(),
        "mirror/release"
    );
    assert_eq!(
        String::from_utf8_lossy(&repo.git(&["config", "branch.release.remote"]).stdout).trim(),
        "origin"
    );
    assert_eq!(
        String::from_utf8_lossy(&repo.git(&["config", "branch.release.merge"]).stdout).trim(),
        "refs/heads/release"
    );
}
