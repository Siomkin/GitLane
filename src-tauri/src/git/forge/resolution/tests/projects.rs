use super::super::*;
use super::support::TempRepo;

fn project_for_gitlab(path: &str) -> Option<(String, String)> {
    project_for(path, ForgeKind::GitLab)
}

fn project_for_origin(path: &str) -> Option<(String, String)> {
    project_for(path, ForgeKind::CursorOrigin)
}

#[test]
fn summary_web_url_keeps_the_remote_scheme_and_port() {
    for (remote, web) in [
        (
            "https://gitlab.example.com:8443/team/app.git",
            "https://gitlab.example.com:8443/team/app",
        ),
        (
            "http://gitlab.example.com/team/app.git",
            "http://gitlab.example.com/team/app",
        ),
        (
            "git@gitlab.example.com:team/app.git",
            "https://gitlab.example.com/team/app",
        ),
        (
            "ssh://git@gitlab.example.com:2222/team/app.git",
            "https://gitlab.example.com/team/app",
        ),
    ] {
        let repo = TempRepo::init("web-url", remote);
        assert_eq!(
            summary(repo.0.to_str().unwrap()).web_url.as_deref(),
            Some(web),
            "{remote}"
        );
    }
}

#[test]
fn gitlab_project_for_parses_https_ssh_and_preserves_https_port() {
    let https = TempRepo::init("https", "https://gitlab.com/group/repo.git");
    assert_eq!(
        project_for_gitlab(https.0.to_str().unwrap()),
        Some(("gitlab.com".into(), "group/repo".into()))
    );

    // Nested subgroups keep the full namespace path (the REST project id).
    let ssh = TempRepo::init("ssh", "git@gitlab.com:group/sub/repo.git");
    assert_eq!(
        project_for_gitlab(ssh.0.to_str().unwrap()),
        Some(("gitlab.com".into(), "group/sub/repo".into()))
    );

    // A custom HTTPS port is preserved so the REST base URL is correct.
    let ported = TempRepo::init("port", "https://gitlab.example.com:8443/team/app.git");
    assert_eq!(
        project_for_gitlab(ported.0.to_str().unwrap()),
        Some(("gitlab.example.com:8443".into(), "team/app".into()))
    );

    // An SSH custom port is the transport port, not the API port — dropped.
    let ssh_port = TempRepo::init("sshport", "ssh://git@gitlab.example.com:2222/team/app.git");
    assert_eq!(
        project_for_gitlab(ssh_port.0.to_str().unwrap()),
        Some(("gitlab.example.com".into(), "team/app".into()))
    );

    // A non-GitLab remote yields nothing.
    let gh = TempRepo::init("gh", "https://github.com/o/r.git");
    assert_eq!(project_for_gitlab(gh.0.to_str().unwrap()), None);
}

#[test]
fn origin_project_for_parses_https_and_ssh() {
    let host = ForgeKind::CURSOR_ORIGIN_HOST;
    let https = TempRepo::init("origin-https", &format!("https://{host}/acme/app.git"));
    assert_eq!(
        project_for_origin(https.0.to_str().unwrap()),
        Some((host.into(), "acme/app".into()))
    );

    let ssh = TempRepo::init("origin-ssh", &format!("git@{host}:acme/app.git"));
    assert_eq!(
        project_for_origin(ssh.0.to_str().unwrap()),
        Some((host.into(), "acme/app".into()))
    );

    let gh = TempRepo::init("origin-gh", "https://github.com/o/r.git");
    assert_eq!(project_for_origin(gh.0.to_str().unwrap()), None);
}

#[test]
fn bitbucket_repo_parses_workspace_and_slug_from_https_and_ssh() {
    let https = TempRepo::init("bb-https", "https://bitbucket.org/team/app.git");
    assert_eq!(
        bitbucket_repo(https.0.to_str().unwrap()),
        Some(("bitbucket.org".into(), "team".into(), "app".into()))
    );

    // scp-form SSH remote resolves the same workspace/slug.
    let ssh = TempRepo::init("bb-ssh", "git@bitbucket.org:team/app.git");
    assert_eq!(
        bitbucket_repo(ssh.0.to_str().unwrap()),
        Some(("bitbucket.org".into(), "team".into(), "app".into()))
    );

    // A non-Bitbucket remote yields nothing.
    let gh = TempRepo::init("bb-gh", "https://github.com/o/r.git");
    assert_eq!(bitbucket_repo(gh.0.to_str().unwrap()), None);

    // A malformed single-segment path is not a valid workspace/slug → None,
    // so the provider reports a clear resolution error rather than a bad path.
    let bare = TempRepo::init("bb-bare", "https://bitbucket.org/loneslug.git");
    assert_eq!(bitbucket_repo(bare.0.to_str().unwrap()), None);
}
