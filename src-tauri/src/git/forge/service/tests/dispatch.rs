use super::super::super::domain::GithubRepository;
use super::super::*;
use super::support::{TempRepo, account, remote};
use crate::git::forge::ForgeKind;

#[test]
fn list_prs_on_a_bitbucket_repo_dispatches_and_requires_a_token() {
    let repo = TempRepo::init("bb", "https://bitbucket.org/team/app.git");
    let err = context(repo.path(), None)
        .and_then(|(provider, ctx)| provider.list_prs(&ctx))
        .expect_err("no token → error");
    let msg = err.to_ipc_string();
    assert!(msg.contains("Bitbucket"));
    assert!(msg.contains("keychain token"));
    assert!(!msg.contains("gh auth"), "must not use gh wording");
}

#[test]
fn list_prs_rejects_a_bitbucket_server_host() {
    let repo = TempRepo::init("bbserver", "https://bitbucket.example.com/team/app.git");
    let err = context(repo.path(), None)
        .and_then(|(provider, ctx)| provider.list_prs(&ctx))
        .expect_err("server host → error");
    let msg = err.to_ipc_string();
    assert!(msg.contains("Bitbucket Cloud"));
    assert!(msg.contains("bitbucket.example.com"));
}

#[test]
fn a_ghes_auth_failure_names_the_repository_host_and_bound_account() {
    let ctx = GithubContext {
        pr_repository_id: String::new(),
        workdir: "/nonexistent".into(),
        repository: GithubRepository {
            host: forge::ApiAuthority::new("ghe.example.test:8443".into()),
            owner: "o".into(),
            name: "r".into(),
        },
        api_root: "https://ghe.example.test:8443".into(),
        account: Some(account("ghe.example.test")),
    };
    let failure = "HTTP 401: Bad credentials (https://ghe.example.test/api/graphql)".to_string();
    let err = GithubError::from_command_in(&ctx, "list pull requests", failure.clone());
    let msg = err.to_ipc_string();
    let write = GithubError::from_command_in(&ctx, "approve pull request", failure);
    assert_eq!(write.to_ipc_string(), msg);
    assert!(msg.contains("--hostname ghe.example.test`"));
    assert!(msg.contains("@account-that-does-not-exist"));
    assert!(!msg.contains("github.com"));
    assert_eq!(
        crate::git::types::CommandError::from(err).kind,
        crate::git::types::CommandErrorKind::Auth
    );
}

#[test]
fn provider_for_rejects_other_forges_and_blocks_keychain_forges_on_agent() {
    assert!(matches!(
        provider_for(Some(&remote(ForgeKind::AzureDevOps, "dev.azure.com"))),
        Err(GithubError::UnsupportedForge { .. })
    ));
    ON_AGENT.with(|c| c.set(true));
    for kind in [
        ForgeKind::Bitbucket,
        ForgeKind::CursorOrigin,
        ForgeKind::Gitea,
        ForgeKind::Forgejo,
    ] {
        let result = provider_for(Some(&remote(kind, "example.test")));
        assert!(
            matches!(result, Err(GithubError::UnsupportedOnRemote { .. })),
            "{kind:?} should be UnsupportedOnRemote on agent"
        );
    }
    ON_AGENT.with(|c| c.set(false));
}

#[test]
fn unclassified_custom_host_without_account_returns_unsupported_instead_of_gh() {
    let repo = TempRepo::init(
        "custom-unclassified",
        "https://git.example.com:3000/alice/acme.git",
    );
    let err = match context(repo.path(), None) {
        Err(err) => err,
        Ok(_) => panic!("unclassified custom host without bound account must fail"),
    };
    assert!(
        matches!(err, GithubError::UnsupportedForge { .. }),
        "expected UnsupportedForge, got {err:?}"
    );
    let msg = err.to_ipc_string();
    assert!(msg.contains("git.example.com:3000"));
    assert!(!msg.contains("gh auth"));
}

#[test]
fn gitea_override_on_custom_domain_dispatches_to_gitea_and_prompts_for_token() {
    let repo = TempRepo::init(
        "custom-gitea-override",
        "ssh://git@git.example.com:2222/alice/acme.git",
    );
    {
        let opened = git2::Repository::open(&repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
        cfg.set_str(
            "remote.origin.gitlaneWebUrl",
            "https://git.example.com:3000",
        )
        .unwrap();
    }
    let err = context(repo.path(), None)
        .and_then(|(provider, ctx)| provider.list_prs(&ctx))
        .expect_err("no token → missing Gitea token error");
    let msg = err.to_ipc_string();
    assert!(msg.contains("Gitea"));
    assert!(msg.contains("git.example.com:3000"));
    assert!(!msg.contains("gh auth"));
}
