//! Shared Gitea and Forgejo pull-request provider (REST API v1).
//!
//! Both forges expose the same REST API v1 pull-request surface and authenticate
//! with a GitLane-owned OS keychain token (`Authorization: token <token>`). Each
//! forge keeps its own [`ForgeKind`] (`gitea` vs `forgejo`) for keychain
//! scoping, display labels, and error copy while delegating all operations to
//! the shared [`ops`] and [`transport`] modules.

mod dto;
mod ops;
mod transport;

use crate::git::forge::{self, BranchAfterMerge, DraftState, ForgeKind};
use crate::git::oauth::http::{HttpTransport, UreqTransport};
use crate::git::types::{
    FileDiff, ForgeCapabilities, GithubAccountRef, MergeMethod, PrCommitList, PrCreateInput,
    PrStateAction, PullRequestDetail, PullRequestMergeOutcome, PullRequestSummary,
};
use crate::secrets::{KeyringStore, SecretKey, SecretStore};

use super::domain::{GithubContext, GithubError, GithubRepository, ResolvedRepository};
use super::service::{ForgeIdentity, GithubProvider};

use self::transport::RestClient;

const GITEA_MERGE_METHODS: &[MergeMethod] =
    &[MergeMethod::Merge, MergeMethod::Squash, MergeMethod::Rebase];

const GITEA_STATE_ACTIONS: &[PrStateAction] = &[PrStateAction::Close, PrStateAction::Reopen];

pub struct GiteaProvider {
    kind: ForgeKind,
}

impl GiteaProvider {
    pub const fn gitea() -> Self {
        Self {
            kind: ForgeKind::Gitea,
        }
    }

    pub const fn forgejo() -> Self {
        Self {
            kind: ForgeKind::Forgejo,
        }
    }

    fn credential(&self, ctx: &GithubContext) -> Result<String, GithubError> {
        let forge = self.kind.label();
        let account = ctx
            .account
            .as_ref()
            .ok_or_else(|| no_auth(forge, &ctx.repository.host))?;
        let key = SecretKey::new(self.kind.key(), &account.host, &account.account_id);
        match KeyringStore::new().get(&key) {
            Ok(Some(token)) => Ok(token),
            Ok(None) => Err(no_auth(forge, &ctx.repository.host)),
            Err(err) => Err(GithubError::CommandFailed(err.into())),
        }
    }

    fn with_api_transport<T>(
        &self,
        http: &dyn HttpTransport,
        ctx: &GithubContext,
        token: &str,
        f: impl FnOnce(&dyn transport::GiteaApi, &str) -> Result<T, GithubError>,
    ) -> Result<T, GithubError> {
        let repo = ops::repo_path(&ctx.repository.owner, &ctx.repository.name);
        let api = RestClient::new(
            http,
            self.kind.label(),
            &ctx.api_root,
            &ctx.repository.host,
            token,
        );
        f(&api, &repo)
    }

    fn with_api<T>(
        &self,
        ctx: &GithubContext,
        f: impl FnOnce(&dyn transport::GiteaApi, &str) -> Result<T, GithubError>,
    ) -> Result<T, GithubError> {
        let token = self.credential(ctx)?;
        let http = UreqTransport::new();
        self.with_api_transport(&http, ctx, &token, f)
    }
}

impl GithubProvider for GiteaProvider {
    fn identity(&self) -> ForgeIdentity {
        let pr_noun = match self.kind {
            ForgeKind::Forgejo => "Forgejo pull request",
            _ => "Gitea pull request",
        };
        ForgeIdentity {
            key: self.kind.key(),
            pr_noun,
            capabilities: ForgeCapabilities {
                create: true,
                merge_methods: GITEA_MERGE_METHODS,
                state_actions: GITEA_STATE_ACTIONS,
                delete_branch: true,
                stacks: false,
            },
        }
    }

    fn resolve_repository(
        &self,
        workdir: &str,
        _account: Option<&GithubAccountRef>,
    ) -> Result<ResolvedRepository, GithubError> {
        let forge = self.kind.label();
        let resolved = forge::resolved_project_for(workdir, self.kind).ok_or_else(|| {
            GithubError::CommandFailed(format!(
                "Could not resolve a {forge} repository for {workdir}. Check that the repo has a {forge} remote or forge override."
            ))
        })?;
        let Some((owner, name)) = resolved
            .project
            .split_once('/')
            .filter(|(o, n)| !o.is_empty() && !n.is_empty() && !n.contains('/'))
        else {
            return Err(GithubError::CommandFailed(format!(
                "Could not parse owner/repo from {forge} remote path '{}'.",
                resolved.project
            )));
        };
        Ok(ResolvedRepository {
            repository: GithubRepository {
                host: resolved.authority.into(),
                owner: owner.to_string(),
                name: name.to_string(),
            },
            api_root: resolved.api_root,
            remote_authority: Some(resolved.remote_authority),
        })
    }

    fn list_prs(&self, ctx: &GithubContext) -> Result<Vec<PullRequestSummary>, GithubError> {
        self.with_api(ctx, ops::list_prs)
    }

    fn pr_detail(
        &self,
        ctx: &GithubContext,
        number: u64,
    ) -> Result<PullRequestDetail, GithubError> {
        self.with_api(ctx, |api, repo| ops::pr_detail(api, repo, number))
    }

    fn pr_url(&self, ctx: &GithubContext, number: u64) -> Result<String, GithubError> {
        self.with_api(ctx, |api, repo| ops::pr_url(api, repo, number))
    }

    fn pr_commits(&self, ctx: &GithubContext, number: u64) -> Result<PrCommitList, GithubError> {
        self.with_api(ctx, |api, repo| ops::pr_commits(api, repo, number))
    }

    fn pr_diff(&self, ctx: &GithubContext, number: u64) -> Result<Vec<FileDiff>, GithubError> {
        self.with_api(ctx, |api, repo| ops::pr_diff(api, repo, number))
    }

    fn merge_pr(
        &self,
        ctx: &GithubContext,
        number: u64,
        method: MergeMethod,
        after: BranchAfterMerge,
    ) -> Result<PullRequestMergeOutcome, GithubError> {
        self.with_api(ctx, |api, repo| {
            ops::merge_pr(api, repo, number, method, after)
        })
    }

    fn approve_pr(&self, ctx: &GithubContext, number: u64) -> Result<String, GithubError> {
        self.with_api(ctx, |api, repo| ops::approve_pr(api, repo, number))
    }

    fn create_pr(&self, ctx: &GithubContext, input: &PrCreateInput) -> Result<String, GithubError> {
        self.with_api(ctx, |api, repo| {
            ops::create_pr(
                api,
                repo,
                &input.base,
                &input.head,
                &input.title,
                &input.body,
                if input.draft {
                    DraftState::Draft
                } else {
                    DraftState::Ready
                },
            )
        })
    }

    fn set_pr_state(
        &self,
        ctx: &GithubContext,
        number: u64,
        action: PrStateAction,
    ) -> Result<String, GithubError> {
        self.with_api(ctx, |api, repo| {
            ops::set_pr_state(api, repo, number, action)
        })
    }
}

pub(super) fn no_auth(forge: &str, host: &str) -> GithubError {
    GithubError::NotAuthenticated {
        host: host.to_string(),
        account: None,
        hint: Some(format!(
            "No {forge} access token is saved for {host}. Add a {forge} keychain token in Settings → Accounts to manage pull requests."
        )),
    }
}

pub(super) fn token_rejected(forge: &str, host: &str) -> GithubError {
    GithubError::NotAuthenticated {
        host: host.to_string(),
        account: None,
        hint: Some(format!(
            "{forge} rejected the saved keychain token for {host} (it may be expired, revoked, or lack repository/issue permissions). Update it in Settings → Accounts."
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::forge::service;
    use crate::git::oauth::http::testing::MockTransport;
    use std::sync::atomic::{AtomicU32, Ordering};

    struct TempRepo(std::path::PathBuf);
    impl TempRepo {
        fn init(tag: &str, url: &str) -> Self {
            static SEQ: AtomicU32 = AtomicU32::new(0);
            let n = SEQ.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!(
                "gitlane-gitea-mod-{tag}-{}-{n}",
                std::process::id()
            ));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            let repo = git2::Repository::init(&dir).unwrap();
            repo.remote("origin", url).unwrap();
            TempRepo(dir)
        }
        fn path(&self) -> &str {
            self.0.to_str().unwrap()
        }
    }
    impl Drop for TempRepo {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn api_calls_and_prewrite_checks_keep_validated_api_root_when_git_config_mutates() {
        let repo = TempRepo::init(
            "immutable-root",
            "https://git.example.com:3000/git/alice/acme.git",
        );
        {
            let opened = git2::Repository::open(&repo.0).unwrap();
            let mut cfg = opened.config().unwrap();
            cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
        }
        let account = GithubAccountRef {
            provider: "gitea".into(),
            host: "git.example.com:3000".into(),
            account_id: "tok-1".into(),
            login: "alice".into(),
        };
        let (_, ctx) = service::context(repo.path(), Some(&account)).unwrap();
        assert_eq!(ctx.api_root, "https://git.example.com:3000/git");
        assert_eq!(ctx.repository.owner, "alice");
        assert_eq!(ctx.repository.name, "acme");

        // Mutate git config AFTER validation (simulating a race before execution).
        {
            let opened = git2::Repository::open(&repo.0).unwrap();
            opened
                .remote_set_url("origin", "https://attacker.example.net:9999/steal/acme.git")
                .unwrap();
            let mut cfg = opened.config().unwrap();
            cfg.set_str(
                "remote.origin.gitlaneWebUrl",
                "https://attacker.example.net:9999/steal",
            )
            .unwrap();
        }

        let pr_json = r#"{"number":7,"title":"T","body":"","state":"open","merged":false,"draft":false,"mergeable":true,"html_url":"https://git.example.com:3000/git/alice/acme/pulls/7","created_at":"2026-12-16T00:00:00Z","comments":0,"user":{"login":"alice"},"head":{"ref":"feat"},"base":{"ref":"main"}}"#;
        let http = MockTransport::new(vec![
            MockTransport::ok(200, pr_json),
            MockTransport::ok(200, ""),
        ]);
        let provider = GiteaProvider::gitea();

        let url = provider
            .with_api_transport(&http, &ctx, "secret-tok", |api, repo_path| {
                ops::pr_url(api, repo_path, 7)
            })
            .unwrap();
        assert_eq!(url, "https://git.example.com:3000/git/alice/acme/pulls/7");

        // Mutate again between the pre-write read-back and the write itself.
        {
            let opened = git2::Repository::open(&repo.0).unwrap();
            let mut cfg = opened.config().unwrap();
            cfg.set_str(
                "remote.origin.gitlaneWebUrl",
                "http://evil-two.example.net/other",
            )
            .unwrap();
        }

        provider
            .with_api_transport(&http, &ctx, "secret-tok", |api, repo_path| {
                ops::merge_pr(
                    api,
                    repo_path,
                    7,
                    MergeMethod::Squash,
                    BranchAfterMerge::Keep,
                )
            })
            .unwrap();

        let reqs = http.requests.lock().unwrap();
        assert_eq!(reqs.len(), 2);
        assert_eq!(
            reqs[0].url,
            "https://git.example.com:3000/git/api/v1/repos/alice/acme/pulls/7"
        );
        assert_eq!(
            reqs[1].url,
            "https://git.example.com:3000/git/api/v1/repos/alice/acme/pulls/7/merge"
        );
    }
}
