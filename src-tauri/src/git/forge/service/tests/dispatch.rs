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
    assert!(msg.contains("Bitbucket"), "{msg}");
    assert!(msg.contains("keychain token"), "{msg}");
    assert!(!msg.contains("gh auth"), "must not use gh wording: {msg}");
}

#[test]
fn list_prs_rejects_a_bitbucket_server_host() {
    let repo = TempRepo::init("bbserver", "https://bitbucket.example.com/team/app.git");
    let err = context(repo.path(), None)
        .and_then(|(provider, ctx)| provider.list_prs(&ctx))
        .expect_err("server host → error");
    let msg = err.to_ipc_string();
    assert!(msg.contains("Bitbucket Cloud"), "{msg}");
    assert!(msg.contains("bitbucket.example.com"), "{msg}");
}

#[test]
fn a_declining_forge_names_itself_and_what_it_calls_a_pull_request() {
    assert_eq!(
        GitLabProvider.unsupported("Commenting").to_ipc_string(),
        "Commenting isn't supported for GitLab merge requests in GitLane yet."
    );
    assert_eq!(
        BitbucketProvider
            .unsupported("Closing or reopening")
            .to_ipc_string(),
        "Closing or reopening isn't supported for Bitbucket pull requests in GitLane yet."
    );
    let stacks = GitLabProvider.no_stacks("merge").to_ipc_string();
    assert!(stacks.contains("GitHub feature"), "{stacks}");
    assert!(stacks.contains("GitLab merge requests"), "{stacks}");
    for msg in [
        GitLabProvider.unsupported("Commenting").to_ipc_string(),
        BitbucketProvider.no_stacks("link").to_ipc_string(),
    ] {
        assert!(!msg.contains("gh auth"), "gh wording leaked: {msg}");
    }
}

#[test]
fn provider_for_selects_by_forge() {
    assert_eq!(
        provider_for(Some(&remote(ForgeKind::GitHub, "github.com")))
            .unwrap()
            .identity()
            .key,
        "gh"
    );
    assert!(matches!(
        provider_for(None),
        Err(GithubError::UnsupportedForge { .. })
    ));
    assert_eq!(
        provider_for(Some(&remote(ForgeKind::GitLab, "gitlab.com")))
            .unwrap()
            .identity()
            .key,
        "gitlab"
    );
    assert_eq!(
        provider_for(Some(&remote(ForgeKind::Bitbucket, "bitbucket.org")))
            .unwrap()
            .identity()
            .key,
        "bitbucket"
    );
    assert_eq!(
        provider_for(Some(&remote(ForgeKind::Gitea, "git.example.com:3000")))
            .unwrap()
            .identity()
            .key,
        "gitea"
    );
    assert_eq!(
        provider_for(Some(&remote(ForgeKind::Forgejo, "codeberg.org")))
            .unwrap()
            .identity()
            .key,
        "forgejo"
    );
    assert_eq!(
        provider_for(Some(&remote(
            ForgeKind::CursorOrigin,
            ForgeKind::CURSOR_ORIGIN_HOST,
        )))
        .unwrap()
        .identity()
        .key,
        ForgeKind::CursorOrigin.key()
    );
}

#[test]
fn every_absent_capability_is_a_refusing_adapter_method() {
    let ctx = GithubContext {
        pr_repository_id: String::new(),
        workdir: "/nonexistent".into(),
        repository: GithubRepository {
            host: forge::ApiAuthority::new("example.test".into()),
            owner: "o".into(),
            name: "r".into(),
        },
        api_root: "https://example.test".into(),
        account: None,
    };
    for provider in pr_providers() {
        let identity = provider.identity();
        let caps = identity.capabilities;
        assert!(caps.create, "{} should create", identity.key);
        assert!(caps.merge_methods.contains(&MergeMethod::Merge));
        if !caps.stacks {
            assert!(provider.merge_stack(&ctx, 1, MergeMethod::Merge).is_err());
            assert!(provider.link_stack(&ctx, &[1, 2]).is_err());
        }
        if caps.state_actions.is_empty() {
            for action in [
                PrStateAction::Close,
                PrStateAction::Reopen,
                PrStateAction::Ready,
            ] {
                assert!(
                    provider.set_pr_state(&ctx, 1, action).is_err(),
                    "{} declares no state actions but accepted {action:?}",
                    identity.key
                );
            }
        }
    }
    let with = |f: fn(&ForgeCapabilities) -> bool| -> Vec<&str> {
        pr_providers()
            .iter()
            .filter(|p| f(&p.identity().capabilities))
            .map(|p| p.identity().key)
            .collect()
    };
    assert_eq!(with(|c| c.stacks), ["gh"]);
    assert_eq!(
        with(|c| c.merge_methods.contains(&MergeMethod::Rebase)),
        ["gh", "gitea", "forgejo"]
    );
    assert_eq!(with(|c| !c.delete_branch), [ForgeKind::CursorOrigin.key()]);
    assert_eq!(
        with(|c| !c.state_actions.is_empty()),
        ["gh", "gitea", "forgejo", ForgeKind::CursorOrigin.key()]
    );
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
    assert!(msg.contains("--hostname ghe.example.test`"), "{msg}");
    assert!(msg.contains("@account-that-does-not-exist"), "{msg}");
    assert!(!msg.contains("github.com"), "{msg}");
    assert_eq!(
        crate::git::types::CommandError::from(err).kind,
        crate::git::types::CommandErrorKind::Auth
    );
}

#[test]
fn unsupported_forge_message_names_every_pr_forge() {
    let message = GithubError::UnsupportedForge {
        forge: "Azure DevOps".into(),
        host: "dev.azure.com".into(),
    }
    .to_ipc_string();
    for noun in [
        "GitHub pull requests",
        "GitLab merge requests",
        "Bitbucket pull requests",
        "Gitea pull requests",
        "Forgejo pull requests",
        "Cursor Origin pull requests",
    ] {
        assert!(message.contains(noun), "{message:?} should name {noun}");
    }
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
    assert!(msg.contains("git.example.com:3000"), "{msg}");
    assert!(!msg.contains("gh auth"), "{msg}");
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
    assert!(msg.contains("Gitea"), "{msg}");
    assert!(msg.contains("git.example.com:3000"), "{msg}");
    assert!(!msg.contains("gh auth"), "{msg}");
}
