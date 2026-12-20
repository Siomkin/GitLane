//! Unrelated-history and shallow-boundary divergence refusals for remote checkout.

use super::super::support::*;

#[test]
fn checkout_remote_branch_refuses_unrelated_history_as_diverged() {
    let repo = TempRepo::new("checkout-unrelated-history");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("main.txt"), "main\n").unwrap();
    repo.git_ok(&["add", "main.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "main root"]);
    let main_tip = rev_parse(&repo, "HEAD");

    // Create local `release` on an orphan root with a distinct tree.
    repo.git_ok(&["checkout", "-q", "--orphan", "release"]);
    repo.git_ok(&["rm", "-rf", "-q", "."]);
    std::fs::write(repo.0.join("local.txt"), "local root\n").unwrap();
    repo.git_ok(&["add", "local.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "local release root"]);
    let local_release = rev_parse(&repo, "HEAD");

    // Create an unrelated remote ref `refs/remotes/origin/release` with a different root commit.
    repo.git_ok(&["checkout", "-q", "--orphan", "remote-tmp"]);
    repo.git_ok(&["rm", "-rf", "-q", "."]);
    std::fs::write(repo.0.join("remote.txt"), "remote root\n").unwrap();
    repo.git_ok(&["add", "remote.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "remote release root"]);
    let remote_release = rev_parse(&repo, "HEAD");
    repo.git_ok(&["update-ref", "refs/remotes/origin/release", &remote_release]);

    repo.git_ok(&["checkout", "-q", "main"]);
    repo.git_ok(&["branch", "-D", "remote-tmp"]);

    let error = checkout_remote_branch(repo.path(), "origin", "release")
        .expect_err("unrelated histories must be refused as diverged")
        .to_string();

    assert!(error.contains("have diverged"), "unexpected: {error}");
    assert!(
        error.contains("refs/heads/release") && error.contains("refs/remotes/origin/release"),
        "error should name both refs: {error}"
    );
    assert_eq!(rev_parse(&repo, "HEAD"), main_tip);
    assert_eq!(rev_parse(&repo, "refs/heads/release"), local_release);
}

#[test]
fn checkout_remote_branch_refuses_shallow_boundary_commits_with_same_tree_and_different_parents() {
    let repo = TempRepo::new("checkout-shallow-same-tree");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.name", "GitLane Test"]);
    repo.git_ok(&["config", "user.email", "gitlane@example.test"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("file.txt"), "v1\n").unwrap();
    repo.git_ok(&["add", "file.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "parent-a"]);
    let parent_a = rev_parse(&repo, "HEAD");

    // Create a second distinct parent commit on an orphan branch.
    repo.git_ok(&["checkout", "-q", "--orphan", "other-root"]);
    repo.git_ok(&["rm", "-rf", "-q", "."]);
    std::fs::write(repo.0.join("other.txt"), "other\n").unwrap();
    repo.git_ok(&["add", "other.txt"]);
    repo.git_ok(&["commit", "-q", "-m", "parent-b"]);
    let parent_b = rev_parse(&repo, "HEAD");

    // Build two commits with the exact same tree but different real parents.
    repo.git_ok(&["checkout", "-q", "main"]);
    let shared_tree = rev_parse(&repo, "HEAD^{tree}");
    let local_release = String::from_utf8_lossy(
        &repo
            .git(&[
                "commit-tree",
                &shared_tree,
                "-p",
                &parent_a,
                "-m",
                "local release",
            ])
            .stdout,
    )
    .trim()
    .to_string();
    let remote_release = String::from_utf8_lossy(
        &repo
            .git(&[
                "commit-tree",
                &shared_tree,
                "-p",
                &parent_b,
                "-m",
                "remote release",
            ])
            .stdout,
    )
    .trim()
    .to_string();

    repo.git_ok(&["update-ref", "refs/heads/release", &local_release]);
    repo.git_ok(&["update-ref", "refs/remotes/origin/release", &remote_release]);

    // Mark both tips as shallow boundaries so `git rev-list --parents` hides
    // their parents and `git merge-base` exits 1 with no common ancestor.
    std::fs::write(
        repo.0.join(".git/shallow"),
        format!("{local_release}\n{remote_release}\n"),
    )
    .unwrap();

    let error = checkout_remote_branch(repo.path(), "origin", "release")
        .expect_err("shallow boundary commits with different real parents must refuse")
        .to_string();

    assert!(error.contains("have diverged"), "unexpected: {error}");
    assert_eq!(rev_parse(&repo, "refs/heads/release"), local_release);
    assert_eq!(rev_parse(&repo, "HEAD"), parent_a);
}
