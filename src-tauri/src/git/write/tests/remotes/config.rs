//! What the remote configuration implies: which remote selects the forge, and
//! how transport credentials resolve across split fetch/push authorities.

use super::super::support::*;

#[test]
fn default_remote_drives_forge_even_when_listed_after_another() {
    let repo = TempRepo::new("remote-default");
    repo.git_ok(&["init", "-q"]);
    // upstream (GitLab) is added first; origin (GitHub) second. origin is the
    // default push remote, so it must win both the Remotes panel and the toolbar.
    repo.git_ok(&[
        "remote",
        "add",
        "upstream",
        "https://gitlab.com/up/stream.git",
    ]);
    repo.git_ok(&["remote", "add", "origin", "https://github.com/me/repo.git"]);

    let remotes = crate::git::read::list_remotes(repo.path()).unwrap();
    let origin = remotes.iter().find(|r| r.name == "origin").unwrap();
    assert!(
        origin.is_default,
        "origin should be the default push remote"
    );
    assert!(
        !remotes
            .iter()
            .find(|r| r.name == "upstream")
            .unwrap()
            .is_default
    );

    // The toolbar provider reflects the default push remote (GitHub), not the
    // first-listed remote (GitLab).
    let forge = crate::git::forge::summary(repo.path());
    assert_eq!(forge.kind.as_deref(), Some("github"));
    assert_eq!(forge.host.as_deref(), Some("github.com"));
    let caps = forge
        .capabilities
        .expect("a GitHub remote declares capabilities");
    assert!(caps.stacks && caps.delete_branch);
}

#[test]
fn forge_summary_carries_capabilities_only_for_pull_request_forges() {
    let repo = TempRepo::new("remote-capabilities");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&[
        "remote",
        "add",
        "origin",
        "https://dev.azure.com/o/p/_git/r",
    ]);
    let azure = crate::git::forge::summary(repo.path());
    assert_eq!(azure.kind.as_deref(), Some("azure-devops"));
    assert!(azure.capabilities.is_none());

    repo.git_ok(&[
        "remote",
        "set-url",
        "origin",
        "https://origin.cursor.com/o/r.git",
    ]);
    let origin = crate::git::forge::summary(repo.path());
    let caps = origin.capabilities.expect("Origin declares capabilities");
    assert!(caps.create && !caps.delete_branch && !caps.stacks);
    assert_eq!(
        serde_json::to_value(caps).unwrap()["mergeMethods"],
        serde_json::json!(["merge", "squash"])
    );
}

#[test]
fn forge_detect_prefers_the_default_remote() {
    let repo = TempRepo::new("detect-default");
    repo.git_ok(&["init", "-q"]);
    // upstream (GitLab) first, origin (GitHub, the default) second.
    repo.git_ok(&[
        "remote",
        "add",
        "upstream",
        "https://gitlab.com/up/stream.git",
    ]);
    repo.git_ok(&["remote", "add", "origin", "https://github.com/me/repo.git"]);

    // `detect` (used for gh error classification) reflects the default remote.
    let forge = crate::git::forge::detect(repo.path()).unwrap();
    assert_eq!(forge.kind, crate::git::forge::ForgeKind::GitHub);
}

#[test]
fn transport_credentials_follow_split_fetch_and_push_authorities() {
    let repo = TempRepo::new("remote-host-for");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&[
        "remote",
        "add",
        "origin",
        "https://fetch-user@fetch-auth.example.test:8443/owner/repo.git",
    ]);
    assert_eq!(
        crate::git::forge::remote_credential_host_for(
            repo.path(),
            "origin",
            RemoteTransportDirection::Fetch,
        )
        .as_deref(),
        Some("fetch-auth.example.test:8443")
    );
    assert_eq!(
        crate::git::forge::remote_credential_host_for(
            repo.path(),
            "origin",
            RemoteTransportDirection::Push,
        )
        .as_deref(),
        Some("fetch-auth.example.test:8443"),
        "push must fall back to the fetch URL when no push URL is configured"
    );
    repo.git_ok(&[
        "remote",
        "set-url",
        "--push",
        "origin",
        "https://push-user@push-auth.example.test:9443/team/repo.git",
    ]);

    assert_eq!(
        crate::git::forge::remote_credential_host_for(
            repo.path(),
            "origin",
            RemoteTransportDirection::Fetch,
        )
        .as_deref(),
        Some("fetch-auth.example.test:8443")
    );
    assert_eq!(
        crate::git::forge::remote_credential_host_for(
            repo.path(),
            "origin",
            RemoteTransportDirection::Push,
        )
        .as_deref(),
        Some("push-auth.example.test:9443")
    );

    let auth = |credential_host: &str, username: &str, account_id: &str| {
        GitTransportAuthRef::ProviderToken {
            host: credential_host.split(':').next().unwrap().into(),
            credential_host: credential_host.into(),
            username: username.into(),
            provider: crate::git::forge::ForgeKind::GitLab,
            provider_account_id: account_id.into(),
        }
    };
    let fetch_auth = auth(
        "fetch-auth.example.test:8443",
        "fetch-sentinel",
        "fetch-account",
    );
    let push_auth = auth(
        "push-auth.example.test:9443",
        "push-sentinel",
        "push-account",
    );

    assert_eq!(
        credential_for_remote(
            repo.path(),
            "origin",
            RemoteTransportDirection::Fetch,
            Some(&fetch_auth),
        )
        .expect("fetch auth matches fetch URL"),
        TransportCredential::ProviderToken(ProviderTokenBridge {
            credential_host: "fetch-auth.example.test:8443".into(),
            username: "fetch-sentinel".into(),
            provider: "gitlab".into(),
            account_id: "fetch-account".into(),
        })
    );
    assert_eq!(
        credential_for_remote(
            repo.path(),
            "origin",
            RemoteTransportDirection::Push,
            Some(&push_auth),
        )
        .expect("push auth matches push URL"),
        TransportCredential::ProviderToken(ProviderTokenBridge {
            credential_host: "push-auth.example.test:9443".into(),
            username: "push-sentinel".into(),
            provider: "gitlab".into(),
            account_id: "push-account".into(),
        })
    );
    let err = credential_for_remote(
        repo.path(),
        "origin",
        RemoteTransportDirection::Fetch,
        Some(&push_auth),
    )
    .expect_err("push authority must not authenticate fetch");
    assert!(err.contains("fetch-auth.example.test:8443"), "{err}");
    assert!(err.contains("push-auth.example.test:9443"), "{err}");

    assert_eq!(
        crate::git::forge::remote_credential_host_for(
            repo.path(),
            "missing",
            RemoteTransportDirection::Fetch,
        ),
        None
    );
    // A bound remote with no URL has no authority to authenticate: no
    // credential, not an error `fetch` would have to recognise by its text.
    assert_eq!(
        credential_for_remote(
            repo.path(),
            "missing",
            RemoteTransportDirection::Fetch,
            Some(&fetch_auth),
        ),
        Ok(TransportCredential::None)
    );
}

#[test]
fn the_local_tracking_pseudo_remote_never_resolves_credentials() {
    // "." is git's pseudo-remote for a branch tracking another *local* branch:
    // it has no URL, so it must short-circuit to no inline credential even
    // with an auth ref present, rather than failing resolution with a
    // misleading "Remote '.' was not found" error.
    let repo = TempRepo::new("dot-pseudo-remote");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&["remote", "add", "origin", "https://github.com/me/repo.git"]);
    let auth = GitTransportAuthRef::ProviderToken {
        host: "github.com".into(),
        credential_host: "github.com".into(),
        username: "me".into(),
        provider: crate::git::forge::ForgeKind::GitHub,
        provider_account_id: "account".into(),
    };
    for direction in [
        RemoteTransportDirection::Fetch,
        RemoteTransportDirection::Push,
    ] {
        assert_eq!(
            crate::commands::remotes::transport_cred(repo.path(), ".", direction, Some(&auth))
                .expect("'.' never reaches credential resolution"),
            TransportCredential::None
        );
    }
}

/// What git itself records as a branch's upstream remote. Asserting on git's
/// own config keeps these tests pinned to the real shape rather than to our
/// reading of it.
fn upstream_remote_of(repo: &TempRepo, branch: &str) -> String {
    let out = repo.git(&["config", &format!("branch.{branch}.remote")]);
    assert!(out.status.success(), "branch.{branch}.remote should be set");
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

#[test]
fn the_default_push_remote_is_never_the_local_tracking_pseudo_remote() {
    // A branch tracking another local branch makes the upstream remote ".",
    // which is a real operand for a branch push but silently wrong for a
    // tag: `push --delete . refs/tags/v1` deletes the *local* tag and leaves
    // the remote copy for the next fetch to resurrect.
    let (repo, _head) = repo_with_base_commit("dot-default-push-remote");
    repo.git_ok(&["branch", "base"]);
    repo.git_ok(&["checkout", "-q", "-b", "topic", "--track", "base"]);
    assert_eq!(
        upstream_remote_of(&repo, "topic"),
        ".",
        "the branch must be in the shape that reports the pseudo-remote"
    );

    assert_eq!(
        crate::commands::remotes::push_remote_or_default(repo.path(), None),
        "origin"
    );
    // An explicit remote still wins.
    assert_eq!(
        crate::commands::remotes::push_remote_or_default(repo.path(), Some("upstream".into())),
        "upstream"
    );
    // ...but an explicit "." is the same destructive operand, whoever supplied
    // it, so it is rejected rather than passed through.
    assert_eq!(
        crate::commands::remotes::push_remote_or_default(repo.path(), Some(".".into())),
        "origin"
    );
}

#[test]
fn the_tag_push_fallback_picks_the_real_remote_not_a_hardcoded_origin() {
    // Same local-tracking shape, but the repo has no "origin". Rejecting "."
    // must finish git's own walk (origin, else the first remote) instead of
    // naming a remote that does not exist.
    let repo = TempRepo::new("dot-fallback-no-origin");
    repo.git_ok(&["init", "-q", "-b", "main"]);
    repo.git_ok(&["config", "user.email", "t@t.t"]);
    repo.git_ok(&["config", "user.name", "T"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("f.txt"), b"base\n").unwrap();
    repo.git_ok(&["add", "f.txt"]);
    repo.git_ok(&["commit", "-qm", "base"]);
    repo.git_ok(&["remote", "add", "upstream", "https://example.test/u.git"]);
    repo.git_ok(&["branch", "base"]);
    repo.git_ok(&["checkout", "-q", "-b", "topic", "--track", "base"]);
    assert_eq!(upstream_remote_of(&repo, "topic"), ".");

    assert_eq!(
        crate::commands::remotes::push_remote_or_default(repo.path(), None),
        "upstream"
    );
}

#[test]
fn set_remote_forge_config_writes_validates_and_clears_local_git_config() {
    let repo = TempRepo::new("remote-forge-config");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&[
        "remote",
        "add",
        "origin",
        "ssh://git@git.example.com:2222/alice/acme-api.git",
    ]);

    crate::git::write::remotes::set_remote_forge_config(
        repo.path(),
        "origin",
        Some("gitea"),
        Some("https://git.example.com:3000/"),
    )
    .expect("valid forge + webUrl override writes cleanly");

    let remotes = crate::git::read::list_remotes(repo.path()).unwrap();
    assert_eq!(remotes.len(), 1);
    assert_eq!(remotes[0].forge_override.as_deref(), Some("gitea"));
    assert_eq!(
        remotes[0].web_url_override.as_deref(),
        Some("https://git.example.com:3000")
    );

    // Clearing both keys restores auto-detection cleanly and is idempotent.
    crate::git::write::remotes::set_remote_forge_config(repo.path(), "origin", None, None).unwrap();
    crate::git::write::remotes::set_remote_forge_config(repo.path(), "origin", None, None).unwrap();
    let cleared = crate::git::read::list_remotes(repo.path()).unwrap();
    assert_eq!(cleared[0].forge_override, None);
    assert_eq!(cleared[0].web_url_override, None);

    // Invalid inputs are rejected without mutating config.
    assert!(
        crate::git::write::remotes::set_remote_forge_config(
            repo.path(),
            "missing",
            Some("gitea"),
            None
        )
        .is_err()
    );
    assert!(
        crate::git::write::remotes::set_remote_forge_config(
            repo.path(),
            "origin",
            Some("invalid"),
            None
        )
        .is_err()
    );
    assert!(
        crate::git::write::remotes::set_remote_forge_config(
            repo.path(),
            "origin",
            Some("gitea"),
            Some("https://user:pass@git.example.com:3000")
        )
        .is_err()
    );
    assert!(
        crate::git::write::remotes::set_remote_forge_config(
            repo.path(),
            "origin",
            Some("gitea"),
            Some("ssh://git.example.com:2222")
        )
        .is_err()
    );
}
