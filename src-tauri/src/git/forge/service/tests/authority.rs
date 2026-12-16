use super::super::*;
use super::support::{TempRepo, account};
use crate::git::forge::ForgeKind;

#[test]
fn ported_remote_keeps_its_api_port_against_a_portless_account() {
    let repo = TempRepo::init(
        "ghes-port-portless-account",
        "https://ghe.example.test:8443/octo/app.git",
    );
    let selected = account("ghe.example.test");

    let (_, ctx) = context(repo.path(), Some(&selected))
        .expect("a portless account ref must serve its ported remote");
    assert_eq!(
        ctx.repository.host, "ghe.example.test:8443",
        "the remote's explicit HTTPS port is the API port and must survive validation",
    );
}

#[test]
fn https_port_mismatch_is_rejected_before_account_secret_resolution() {
    let repo = TempRepo::init(
        "ghes-port-mismatch",
        "https://ghe.example.test:8443/octo/app.git",
    );
    let selected = account("ghe.example.test:9443");

    let err = match context(repo.path(), Some(&selected)) {
        Err(err) => err,
        Ok(_) => panic!("different HTTPS ports must not share token authority"),
    };
    assert_eq!(
        format!("{err:?}"),
        format!(
            "{:?}",
            GithubError::HostMismatch {
                repo_host: "ghe.example.test:8443".into(),
                account_host: "ghe.example.test:9443".into(),
            }
        )
    );
}

#[test]
fn exact_https_port_builds_context_without_resolving_account_secret() {
    let repo = TempRepo::init(
        "ghes-port-exact",
        "https://ghe.example.test:8443/octo/app.git",
    );
    let selected = account("https://GHE.EXAMPLE.TEST:8443/");

    let (_, ctx) = context(repo.path(), Some(&selected)).expect("exact authority resolves locally");
    assert_eq!(ctx.repository.host, "ghe.example.test:8443");
    assert_eq!(ctx.repository.owner, "octo");
    assert_eq!(ctx.repository.name, "app");
    assert_eq!(ctx.account.unwrap().host, "ghe.example.test:8443");
}

#[test]
fn ssh_transport_host_maps_to_matching_account_api_authority() {
    let selected = account("ghe.example.test:8443");
    for (tag, url) in [
        ("ghes-scp-map", "git@ghe.example.test:octo/app.git"),
        (
            "ghes-ssh-map",
            "ssh://git@ghe.example.test:2222/octo/app.git",
        ),
    ] {
        let repo = TempRepo::init(tag, url);
        let (_, ctx) = context(repo.path(), Some(&selected))
            .expect("same SSH hostname may use the account's HTTPS API port");
        assert_eq!(ctx.repository.host, "ghe.example.test:8443");
        assert_eq!(
            super::super::super::cli::repo_selector(&ctx.repository),
            "ghe.example.test:8443/octo/app",
            "tokened gh commands must target the validated API authority, not the bare SSH host",
        );
    }
}

#[test]
fn ssh_transport_host_rejects_a_different_account_hostname() {
    let repo = TempRepo::init("ghes-ssh-mismatch", "git@ghe.example.test:octo/app.git");
    let selected = account("other.example.test:8443");

    let err = match context(repo.path(), Some(&selected)) {
        Err(err) => err,
        Ok(_) => panic!("different SSH and account hostnames must not share a token"),
    };
    assert_eq!(
        format!("{err:?}"),
        format!(
            "{:?}",
            GithubError::HostMismatch {
                repo_host: "ghe.example.test".into(),
                account_host: "other.example.test:8443".into(),
            }
        )
    );
}

#[test]
fn github_account_on_origin_remote_is_host_mismatch() {
    let repo = TempRepo::init(
        "origin-gh-mismatch",
        &format!("https://{}/acme/app.git", ForgeKind::CURSOR_ORIGIN_HOST),
    );
    let selected = account("github.com");
    let err = match context(repo.path(), Some(&selected)) {
        Err(err) => err,
        Ok(_) => panic!("a GitHub account must not authenticate an Origin remote"),
    };
    assert_eq!(
        format!("{err:?}"),
        format!(
            "{:?}",
            GithubError::HostMismatch {
                repo_host: ForgeKind::CURSOR_ORIGIN_HOST.into(),
                account_host: "github.com".into(),
            }
        )
    );
}

#[test]
fn ssh_gitea_remote_binds_validated_account_port_into_api_root() {
    let repo = TempRepo::init(
        "ssh-gitea-account-port",
        "ssh://git@git.example.com:2222/alice/acme.git",
    );
    {
        let opened = git2::Repository::open(&repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
    }
    let selected = GithubAccountRef {
        provider: "gitea".into(),
        host: "git.example.com:3000".into(),
        account_id: "tok".into(),
        login: "alice".into(),
    };
    let (_, ctx) = context(repo.path(), Some(&selected)).unwrap();
    assert_eq!(ctx.repository.host, "git.example.com:3000");
    assert_eq!(ctx.api_root, "https://git.example.com:3000");
}

#[test]
fn portless_http_remote_rejects_ported_account_and_brackets_bare_ipv6_account() {
    let repo = TempRepo::init(
        "portless-http-reject-port",
        "https://git.example.com/alice/acme.git",
    );
    {
        let opened = git2::Repository::open(&repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
    }
    let ported = GithubAccountRef {
        provider: "native".into(),
        host: "git.example.com:3000".into(),
        account_id: "tok".into(),
        login: "alice".into(),
    };
    let err = match context(repo.path(), Some(&ported)) {
        Err(err) => err,
        Ok(_) => panic!("ported account must not hijack a portless HTTP remote"),
    };
    assert!(
        matches!(err, GithubError::HostMismatch { .. }),
        "expected HostMismatch, got {err:?}"
    );

    let ipv6_repo = TempRepo::init("bare-ipv6-account", "git@[::1]:alice/acme.git");
    {
        let opened = git2::Repository::open(&ipv6_repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
    }
    let bare_ipv6 = GithubAccountRef {
        provider: "native".into(),
        host: "::1".into(),
        account_id: "tok".into(),
        login: "alice".into(),
    };
    let (_, ctx) = context(ipv6_repo.path(), Some(&bare_ipv6)).unwrap();
    assert_eq!(ctx.api_root, "https://[::1]");
}

#[test]
fn unclassified_host_rejects_non_github_account_ref_instead_of_falling_back_to_gh() {
    let repo = TempRepo::init(
        "unclassified-non-gh-account",
        "https://custom.example.test:3000/alice/acme.git",
    );
    let gitea_ref = GithubAccountRef {
        provider: "gitea".into(),
        host: "custom.example.test:3000".into(),
        account_id: "tok".into(),
        login: "alice".into(),
    };
    let err = match context(repo.path(), Some(&gitea_ref)) {
        Err(err) => err,
        Ok(_) => panic!("non-GitHub account on unclassified host must not dispatch to gh"),
    };
    assert!(
        matches!(err, GithubError::UnsupportedForge { .. }),
        "expected UnsupportedForge, got {err:?}"
    );
}
