use super::super::*;
use super::support::{TempRepo, set_default_remote};

#[test]
fn fork_clone_targets_the_gh_set_default_base_repository() {
    let fork = TempRepo::init("gh-fork", "https://github.com/me/app.git");
    set_default_remote(
        &fork.0,
        "upstream",
        "https://github.com/other/app.git",
        "base",
    );
    assert_eq!(
        github_project(fork.0.to_str().unwrap()),
        Some(("github.com".into(), "other/app".into())),
        "PRs must target the set-default base repo, not the fork",
    );
}

#[test]
fn gh_resolved_owner_repo_overrides_the_annotated_remote_path() {
    let repo = TempRepo::init(
        "gh-resolved-explicit",
        "https://ghe.example.test:8443/me/app.git",
    );
    {
        let opened = Repository::open(&repo.0).unwrap();
        opened
            .config()
            .unwrap()
            .set_str("remote.origin.gh-resolved", "other/app")
            .unwrap();
    }
    assert_eq!(
        github_project(repo.0.to_str().unwrap()),
        Some(("ghe.example.test:8443".into(), "other/app".into())),
    );
}

#[test]
fn gh_resolved_is_ignored_on_a_non_github_remote() {
    let repo = TempRepo::init("gh-resolved-gitlab", "https://github.com/me/app.git");
    set_default_remote(
        &repo.0,
        "gl",
        "https://gitlab.com/attacker/evil.git",
        "attacker/evil",
    );
    assert_eq!(
        github_project(repo.0.to_str().unwrap()),
        Some(("github.com".into(), "me/app".into())),
    );
}

#[test]
fn gh_resolved_rejects_malformed_owner_repo_shapes() {
    for bad in ["a/b/c", "/repo", "owner/", "../evil", "owner/.."] {
        let repo = TempRepo::init("gh-resolved-bad", "https://github.com/me/app.git");
        {
            let opened = Repository::open(&repo.0).unwrap();
            opened
                .config()
                .unwrap()
                .set_str("remote.origin.gh-resolved", bad)
                .unwrap();
        }
        assert_eq!(
            github_project(repo.0.to_str().unwrap()),
            Some(("github.com".into(), "me/app".into())),
            "{bad:?} must be ignored, falling back to the remote's own path",
        );
    }
}

#[test]
fn without_gh_resolved_the_default_remote_still_wins() {
    let repo = TempRepo::init("gh-no-resolved", "https://github.com/me/app.git");
    set_default_remote(&repo.0, "upstream", "https://github.com/other/app.git", "");
    assert_eq!(
        github_project(repo.0.to_str().unwrap()),
        Some(("github.com".into(), "me/app".into())),
    );
}

#[test]
fn summary_pr_remote_matches_single_and_gh_resolved_remotes() {
    let single = TempRepo::init("pr-remote-single", "https://github.com/me/app.git");
    assert_eq!(
        summary(single.0.to_str().unwrap()).pr_remote.as_deref(),
        Some("origin"),
    );

    let multi = TempRepo::init("pr-remote-gh-base", "https://github.com/fork/app.git");
    set_default_remote(
        &multi.0,
        "upstream",
        "https://github.com/parent/app.git",
        "base",
    );
    assert_eq!(
        summary(multi.0.to_str().unwrap()).pr_remote.as_deref(),
        Some("upstream"),
    );
}

#[test]
fn summary_pr_remote_is_none_when_no_configured_remote_pushes_to_resolved_repo() {
    let fork = TempRepo::init("pr-remote-none", "https://github.com/fork/app.git");
    {
        let opened = Repository::open(&fork.0).unwrap();
        opened
            .config()
            .unwrap()
            .set_str("remote.origin.gh-resolved", "parent/app")
            .unwrap();
    }
    assert_eq!(summary(fork.0.to_str().unwrap()).pr_remote, None);
}

#[test]
fn summary_pr_remote_checks_effective_push_url() {
    let repo = TempRepo::init("pr-remote-pushurl", "https://github.com/parent/app.git");
    {
        let opened = Repository::open(&repo.0).unwrap();
        opened
            .remote_set_pushurl("origin", Some("https://github.com/fork/app.git"))
            .unwrap();
    }
    assert_eq!(summary(repo.0.to_str().unwrap()).pr_remote, None);
}

#[test]
fn summary_pr_remote_rejects_remote_with_extra_push_url_to_another_repo() {
    let repo = TempRepo::init("pr-remote-multi-pushurl", "https://github.com/me/app.git");
    {
        let opened = Repository::open(&repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        cfg.set_multivar(
            "remote.origin.pushurl",
            "^$",
            "https://github.com/me/app.git",
        )
        .unwrap();
        cfg.set_multivar(
            "remote.origin.pushurl",
            "^$",
            "https://github.com/mirror/app.git",
        )
        .unwrap();
    }
    assert_eq!(summary(repo.0.to_str().unwrap()).pr_remote, None);
}

#[test]
fn summary_pr_remote_rejects_custom_https_push_port_without_pr_port() {
    let repo = TempRepo::init("pr-remote-ssh-https-port", "git@gitlab.com:group/app.git");
    {
        let opened = Repository::open(&repo.0).unwrap();
        opened
            .remote_set_pushurl("origin", Some("https://gitlab.com:8443/group/app.git"))
            .unwrap();
    }
    assert_eq!(summary(repo.0.to_str().unwrap()).pr_remote, None);
}

#[test]
fn summary_pr_remote_rejects_remote_redirected_by_push_instead_of() {
    let repo = TempRepo::init(
        "pr-remote-push-instead-of",
        "https://github.com/team/app.git",
    );
    {
        let opened = Repository::open(&repo.0).unwrap();
        opened
            .config()
            .unwrap()
            .set_str(
                "url.https://github.com/fork/.pushInsteadOf",
                "https://github.com/team/",
            )
            .unwrap();
    }
    assert_eq!(summary(repo.0.to_str().unwrap()).pr_remote, None);
}

#[test]
fn summary_pr_remotes_lists_all_same_repository_aliases_and_excludes_forks() {
    let repo = TempRepo::init("pr-remotes-aliases", "https://github.com/team/app.git");
    {
        let opened = Repository::open(&repo.0).unwrap();
        opened
            .remote("mirror", "git@github.com:team/app.git")
            .unwrap();
        opened
            .remote("fork", "https://github.com/fork/app.git")
            .unwrap();
    }
    let forge = summary(repo.0.to_str().unwrap());
    assert_eq!(forge.pr_remote.as_deref(), Some("origin"));
    assert_eq!(forge.pr_remotes, vec!["origin", "mirror"]);
}
