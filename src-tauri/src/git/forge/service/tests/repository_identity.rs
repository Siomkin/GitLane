use super::super::*;
use super::support::TempRepo;

#[test]
fn pr_repository_id_includes_scheme_and_reverse_proxy_subpath() {
    let repo = TempRepo::init(
        "pr-repo-id-scheme-subpath",
        "https://git.example.com:3000/git/alice/acme.git",
    );
    {
        let opened = git2::Repository::open(&repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
    }
    let original_id = forge::summary(repo.path())
        .pr_repository_id
        .expect("resolved PR repository id");
    let (_, initial_ctx) = context(repo.path(), None).unwrap();
    assert!(initial_ctx.check_pr_repository(&original_id).is_ok());

    // Changing only the subpath must invalidate the repository identity.
    {
        let opened = git2::Repository::open(&repo.0).unwrap();
        opened
            .remote_set_url(
                "origin",
                "https://git.example.com:3000/other/alice/acme.git",
            )
            .unwrap();
    }
    let (_, changed_subpath_ctx) = context(repo.path(), None).unwrap();
    assert!(
        changed_subpath_ctx
            .check_pr_repository(&original_id)
            .is_err()
    );

    // Changing only the scheme (https -> http) must also invalidate it.
    {
        let opened = git2::Repository::open(&repo.0).unwrap();
        opened
            .remote_set_url("origin", "http://git.example.com:3000/git/alice/acme.git")
            .unwrap();
    }
    let (_, changed_scheme_ctx) = context(repo.path(), None).unwrap();
    assert!(
        changed_scheme_ctx
            .check_pr_repository(&original_id)
            .is_err()
    );
}

#[test]
fn https_remote_without_subpath_resolves_with_subpath_web_override_while_keeping_strict_push_check()
{
    // Matches the onboarding fixture: HTTPS git transport at root on port 443,
    // Web & API base URL overridden to port 3000 with a `/git` reverse-proxy subpath.
    let repo = TempRepo::init(
        "https-distinct-web-subpath",
        "https://git.example.com/alice/acme-api.git",
    );
    {
        let opened = git2::Repository::open(&repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
        cfg.set_str(
            "remote.origin.gitlaneWebUrl",
            "https://git.example.com:3000/git",
        )
        .unwrap();
    }

    let info = forge::summary(repo.path());
    assert_eq!(info.kind.as_deref(), Some("gitea"));
    assert_eq!(info.host.as_deref(), Some("git.example.com:3000"));
    assert_eq!(
        info.web_url.as_deref(),
        Some("https://git.example.com:3000/git/alice/acme-api")
    );
    // Distinct transport authority/path must not pass strict auto-publish validation.
    assert_eq!(info.pr_remote, None);

    let selected = GithubAccountRef {
        provider: "gitea".into(),
        host: "git.example.com:3000".into(),
        account_id: "tok-1".into(),
        login: "alice".into(),
    };
    let (_, ctx) = context(repo.path(), Some(&selected)).unwrap();
    assert_eq!(ctx.repository.host, "git.example.com:3000");
    assert_eq!(ctx.repository.owner, "alice");
    assert_eq!(ctx.repository.name, "acme-api");
    assert_eq!(ctx.api_root, "https://git.example.com:3000/git");

    assert!(
        ctx.check_pr_push_urls(
            "origin",
            &["https://git.example.com/alice/acme-api.git".into()]
        )
        .is_err()
    );
    assert!(
        ctx.check_pr_push_urls(
            "origin",
            &["https://git.example.com:3000/git/alice/acme-api.git".into()]
        )
        .is_ok()
    );
}

#[test]
fn ssh_gitea_owner_matching_web_root_subpath_resolves_without_truncating_owner() {
    let repo = TempRepo::init(
        "ssh-owner-matches-subpath",
        "git@git.example.com:git/repo.git",
    );
    {
        let opened = git2::Repository::open(&repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
        cfg.set_str("remote.origin.gitlaneWebUrl", "https://git.example.com/git")
            .unwrap();
    }

    let info = forge::summary(repo.path());
    assert_eq!(info.kind.as_deref(), Some("gitea"));
    assert_eq!(info.host.as_deref(), Some("git.example.com"));
    assert_eq!(
        info.web_url.as_deref(),
        Some("https://git.example.com/git/git/repo")
    );
    assert_eq!(info.pr_remote.as_deref(), Some("origin"));

    let (_, ctx) = context(repo.path(), None).unwrap();
    assert_eq!(ctx.repository.host, "git.example.com");
    assert_eq!(ctx.repository.owner, "git");
    assert_eq!(ctx.repository.name, "repo");
    assert_eq!(ctx.api_root, "https://git.example.com/git");
}
