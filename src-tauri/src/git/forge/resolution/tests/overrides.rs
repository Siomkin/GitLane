use super::super::*;
use super::support::TempRepo;

#[test]
fn summary_and_project_honor_forge_and_web_url_overrides_with_ports_and_subpaths() {
    // SSH remote on a custom domain + separate HTTPS web port + reverse-proxy subpath.
    let repo = TempRepo::init(
        "gitea-override-ssh",
        "ssh://git@git.example.com:2222/alice/acme-api.git",
    );
    {
        let opened = Repository::open(&repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
        cfg.set_str(
            "remote.origin.gitlaneWebUrl",
            "https://git.example.com:3000/git/",
        )
        .unwrap();
    }
    let info = summary(repo.0.to_str().unwrap());
    assert_eq!(info.kind.as_deref(), Some("gitea"));
    assert_eq!(info.forge.as_deref(), Some("Gitea"));
    assert_eq!(info.host.as_deref(), Some("git.example.com:3000"));
    assert_eq!(
        info.web_url.as_deref(),
        Some("https://git.example.com:3000/git/alice/acme-api")
    );
    assert!(info.capabilities.is_some());
    assert_eq!(info.pr_remote.as_deref(), Some("origin"));
    assert_eq!(
        project_for(repo.0.to_str().unwrap(), ForgeKind::Gitea),
        Some(("git.example.com:3000".into(), "alice/acme-api".into()))
    );
    assert_eq!(
        resolved_project_for(repo.0.to_str().unwrap(), ForgeKind::Gitea)
            .map(|r| r.api_root)
            .as_deref(),
        Some("https://git.example.com:3000/git")
    );

    // Plain HTTP self-hosted remote with custom port keeps port in host & webUrl.
    let http_repo = TempRepo::init(
        "gitea-override-http",
        "http://git.lan:3000/git/alice/acme-api.git",
    );
    {
        let opened = Repository::open(&http_repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        cfg.set_str("remote.origin.gitlaneForge", "forgejo")
            .unwrap();
        cfg.set_str("remote.origin.gitlaneWebUrl", "http://git.lan:3000/git")
            .unwrap();
    }
    let http_info = summary(http_repo.0.to_str().unwrap());
    assert_eq!(http_info.kind.as_deref(), Some("forgejo"));
    assert_eq!(http_info.host.as_deref(), Some("git.lan:3000"));
    assert_eq!(
        http_info.web_url.as_deref(),
        Some("http://git.lan:3000/git/alice/acme-api")
    );
    assert_eq!(http_info.pr_remote.as_deref(), Some("origin"));
}

#[test]
fn gitea_and_forgejo_derive_reverse_proxy_subpath_without_web_url_override() {
    let gitea = TempRepo::init(
        "gitea-inferred-subpath",
        "http://git.example.com:3000/git/alice/repo.git",
    );
    {
        let opened = Repository::open(&gitea.0).unwrap();
        opened
            .config()
            .unwrap()
            .set_str("remote.origin.gitlaneForge", "gitea")
            .unwrap();
    }
    let gitea_path = gitea.0.to_str().unwrap();
    let info = summary(gitea_path);
    assert_eq!(info.kind.as_deref(), Some("gitea"));
    assert_eq!(info.host.as_deref(), Some("git.example.com:3000"));
    assert_eq!(
        info.web_url.as_deref(),
        Some("http://git.example.com:3000/git/alice/repo")
    );
    assert_eq!(info.pr_remote.as_deref(), Some("origin"));

    let resolved = resolved_project_for(gitea_path, ForgeKind::Gitea).unwrap();
    assert_eq!(resolved.authority, "git.example.com:3000");
    assert_eq!(resolved.api_root, "http://git.example.com:3000/git");
    assert_eq!(resolved.project, "alice/repo");

    // Multi-segment subpath on an auto-detected Forgejo host needs no override at all.
    let forgejo = TempRepo::init(
        "forgejo-inferred-subpath",
        "https://forgejo.example.com/apps/git/alice/repo.git",
    );
    let forgejo_path = forgejo.0.to_str().unwrap();
    let forgejo_resolved = resolved_project_for(forgejo_path, ForgeKind::Forgejo).unwrap();
    assert_eq!(forgejo_resolved.authority, "forgejo.example.com");
    assert_eq!(
        forgejo_resolved.api_root,
        "https://forgejo.example.com/apps/git"
    );
    assert_eq!(forgejo_resolved.project, "alice/repo");

    // GitLab nested namespaces must stay intact as part of the project path.
    let gitlab = TempRepo::init(
        "gitlab-nested-namespace",
        "https://gitlab.example.com/org/team/repo.git",
    );
    let gitlab_resolved =
        resolved_project_for(gitlab.0.to_str().unwrap(), ForgeKind::GitLab).unwrap();
    assert_eq!(gitlab_resolved.authority, "gitlab.example.com");
    assert_eq!(gitlab_resolved.api_root, "https://gitlab.example.com");
    assert_eq!(gitlab_resolved.project, "org/team/repo");
}
