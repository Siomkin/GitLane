//! GitLab merge-request provider (GL-140).
//!
//! A [`GithubProvider`] implementation for GitLab, selected by [`super::service`]
//! when the repo's remote is a GitLab host. It reuses the provider-neutral
//! `PullRequest*` DTOs and the existing PR list/detail UI unchanged — only the
//! transport and JSON mapping are GitLab-specific.
//!
//! Transport is chosen per operation ([`GitLabProvider::select`]):
//! - a GitLane-owned keychain token for the bound account (OAuth from GL-139 or a
//!   PAT from GL-132) authenticates the direct REST v4 client — the explicit,
//!   user-provided credential wins when present;
//! - otherwise `glab`, when installed, provides zero-config transport (it owns its
//!   own token and host config).
//!
//! The five in-scope actions (list, show + diff, create, merge, approve) live in
//! [`ops`]; out-of-scope PR paths (comments, review threads, close/reopen) return
//! an explicit "not supported yet".

mod dto;
mod ops;
mod transport;

pub(crate) use transport::probe_glab;

use crate::git::forge;
use crate::git::forge::ForgeKind;
use crate::git::forge::{BranchAfterMerge, DraftState};
use crate::git::oauth::http::UreqTransport;
use crate::git::types::{
    FileDiff, GithubAccountRef, MergeMethod, PrCommitList, PrCreateInput, PullRequestDetail,
    PullRequestMergeOutcome, PullRequestSummary,
};
use crate::secrets::{KeyringStore, SecretKey, SecretStore};

use super::domain::{GithubContext, GithubError, GithubRepository, ResolvedRepository};
use super::service::{ForgeIdentity, GithubProvider, MERGE_OR_SQUASH};
use crate::git::types::ForgeCapabilities;

use self::ops::project_id;
use self::transport::{GitlabApi, GlabCli, RestClient};

/// Provider family key for the OS keychain: GitLab tokens (OAuth or PAT) are
/// stored under this provider by GL-132/GL-139, regardless of how the crossing
/// account ref labels its own `provider` field.
const GITLAB_PROVIDER: &str = ForgeKind::GitLab.key();

pub struct GitLabProvider;

/// The chosen transport for one operation. `Rest` carries the resolved keychain
/// token (held only for the duration of the call).
enum Selected {
    Glab,
    Rest(String),
}

/// Whether `api_root` requires settings (`http://` or a reverse-proxy subpath)
/// that `glab api --hostname <host>` cannot represent, so REST must be used.
fn requires_rest_transport(api_root: &str) -> bool {
    match forge::parse_web_url_override(api_root) {
        Ok(parsed) => parsed.scheme() != "https" || !parsed.path_prefix().is_empty(),
        Err(_) => false,
    }
}

impl GitLabProvider {
    /// Pick the transport for `ctx`: a keychain token for the bound account (→
    /// REST), else `glab` when installed and able to represent `ctx.api_root`
    /// (→ zero-config). Errors with an actionable message when neither is
    /// available.
    fn select(&self, ctx: &GithubContext) -> Result<Selected, GithubError> {
        if let Some(account) = ctx.account.as_ref() {
            let key = SecretKey::new(GITLAB_PROVIDER, &account.host, &account.account_id);
            match KeyringStore::new().get(&key) {
                Ok(Some(token)) => return Ok(Selected::Rest(token)),
                // The account was named but its token is gone (deleted outside
                // GitLane) — fall through to glab when glab can represent this root.
                Ok(None) => {}
                Err(e) => return Err(GithubError::CommandFailed(e.into())),
            }
        }
        if requires_rest_transport(&ctx.api_root) {
            return Err(GithubError::NotAuthenticated {
                host: ctx.repository.host.to_string(),
                account: None,
                hint: Some(format!(
                    "GitLab at {} uses a custom scheme or subpath that glab cannot target. Save a GitLab access token for {} in Settings → Accounts to use merge requests.",
                    ctx.api_root, ctx.repository.host
                )),
            });
        }
        if transport::glab_available() {
            return Ok(Selected::Glab);
        }
        // GitLab-specific guidance — never the gh wording.
        Err(no_gitlab_auth(&ctx.repository.host))
    }

    /// Resolve the transport and run `f` against it with the project id, so every
    /// operation shares transport selection. The REST client's `UreqTransport`
    /// and token live only for the call.
    fn with_api<T>(
        &self,
        ctx: &GithubContext,
        f: impl FnOnce(&dyn GitlabApi, &str) -> Result<T, GithubError>,
    ) -> Result<T, GithubError> {
        let id = project_id(&ctx.repository.owner, &ctx.repository.name);
        match self.select(ctx)? {
            Selected::Glab => {
                let api = GlabCli::new(&ctx.workdir, &ctx.repository.host);
                f(&api, &id)
            }
            Selected::Rest(token) => {
                let http = UreqTransport::new();
                let api =
                    RestClient::with_api_root(&http, &ctx.api_root, &ctx.repository.host, &token);
                f(&api, &id)
            }
        }
    }
}

impl GithubProvider for GitLabProvider {
    fn identity(&self) -> ForgeIdentity {
        ForgeIdentity {
            key: GITLAB_PROVIDER,
            pr_noun: "GitLab merge request",
            capabilities: ForgeCapabilities {
                create: true,
                merge_methods: MERGE_OR_SQUASH,
                state_actions: &[],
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
        // Pure libgit2 read of the remote URL — no token, no network. The full
        // namespace path becomes the REST project id; keep the last segment as
        // `name` and the namespace as `owner` so the shared repository shape holds.
        let resolved =
            forge::resolved_project_for(workdir, forge::ForgeKind::GitLab).ok_or_else(|| {
                GithubError::CommandFailed(format!(
                    "Could not resolve a GitLab project for {workdir}. Check that the repo has a GitLab remote."
                ))
            })?;
        let (owner, name) = resolved
            .project
            .rsplit_once('/')
            .map(|(o, n)| (o.to_string(), n.to_string()))
            .unwrap_or_else(|| (String::new(), resolved.project.clone()));
        Ok(ResolvedRepository {
            repository: GithubRepository {
                host: resolved.authority.into(),
                owner,
                name,
            },
            api_root: resolved.api_root,
            remote_authority: Some(resolved.remote_authority),
        })
    }

    fn list_prs(&self, ctx: &GithubContext) -> Result<Vec<PullRequestSummary>, GithubError> {
        self.with_api(ctx, |api, id| ops::list_prs(api, id))
    }

    fn pr_url(&self, ctx: &GithubContext, number: u64) -> Result<String, GithubError> {
        self.with_api(ctx, |api, id| ops::pr_url(api, id, number))
    }

    fn pr_detail(
        &self,
        ctx: &GithubContext,
        number: u64,
    ) -> Result<PullRequestDetail, GithubError> {
        self.with_api(ctx, |api, id| ops::pr_detail(api, id, number))
    }

    fn pr_commits(&self, ctx: &GithubContext, number: u64) -> Result<PrCommitList, GithubError> {
        self.with_api(ctx, |api, id| ops::pr_commits(api, id, number))
    }

    fn pr_diff(&self, ctx: &GithubContext, number: u64) -> Result<Vec<FileDiff>, GithubError> {
        self.with_api(ctx, |api, id| ops::pr_diff(api, id, number))
    }

    fn merge_pr(
        &self,
        ctx: &GithubContext,
        number: u64,
        method: MergeMethod,
        after: BranchAfterMerge,
    ) -> Result<PullRequestMergeOutcome, GithubError> {
        // GitLab's merge API applies `should_remove_source_branch` server-side
        // and reports no partial outcome, so there is nothing to warn about.
        self.with_api(ctx, |api, id| ops::merge_pr(api, id, number, method, after))
            .map(|_| PullRequestMergeOutcome::default())
    }

    fn approve_pr(&self, ctx: &GithubContext, number: u64) -> Result<String, GithubError> {
        self.with_api(ctx, |api, id| ops::approve_pr(api, id, number))
    }

    fn create_pr(&self, ctx: &GithubContext, input: &PrCreateInput) -> Result<String, GithubError> {
        self.with_api(ctx, |api, id| {
            ops::create_pr(
                api,
                id,
                &input.base,
                &input.head,
                &input.title,
                &input.body,
                DraftState::from_draft(input.draft),
            )
        })
    }
}

/// GitLab's "no authentication available" error: `NotAuthenticated` (so the UI
/// offers "Fix authentication…") with GitLab's own recovery steps.
pub(super) fn no_gitlab_auth(host: &str) -> GithubError {
    GithubError::NotAuthenticated {
        host: host.to_string(),
        account: None,
        hint: Some(format!(
            "No GitLab sign-in found for {host}. Run `glab auth login` to use merge requests. GCM/helper or SSH can still handle git transport."
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::forge::service;
    use crate::git::oauth::http::testing::MockTransport;
    use std::sync::atomic::{AtomicU32, Ordering};

    #[test]
    fn no_gitlab_auth_names_glab_and_git_transport_fallbacks_not_gh() {
        let msg = no_gitlab_auth("gitlab.example.com").to_ipc_string();
        assert!(msg.contains("glab auth login"), "{msg}");
        assert!(msg.contains("GCM/helper or SSH"), "{msg}");
        assert!(
            !msg.contains("token"),
            "hidden token path should not be advertised: {msg}"
        );
        assert!(!msg.contains("gh auth"), "must not suggest gh: {msg}");
        assert!(msg.contains("gitlab.example.com"), "{msg}");
    }

    #[test]
    fn gitlab_rest_client_consumes_validated_api_root_with_scheme_port_and_subpath() {
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "gitlane-gitlab-override-{}-{n}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        {
            let repo = git2::Repository::init(&dir).unwrap();
            repo.remote("origin", "http://gitlab.lan:8080/gitlab/org/team/app.git")
                .unwrap();
            let mut cfg = repo.config().unwrap();
            cfg.set_str("remote.origin.gitlaneForge", "gitlab").unwrap();
            cfg.set_str(
                "remote.origin.gitlaneWebUrl",
                "http://gitlab.lan:8080/gitlab",
            )
            .unwrap();
        }

        let (_, ctx) = service::context(dir.to_str().unwrap(), None).unwrap();
        assert_eq!(ctx.api_root, "http://gitlab.lan:8080/gitlab");
        assert_eq!(ctx.repository.owner, "org/team");
        assert_eq!(ctx.repository.name, "app");

        let http = MockTransport::new(vec![MockTransport::ok(200, "[]")]);
        let api = RestClient::with_api_root(&http, &ctx.api_root, &ctx.repository.host, "tok");
        let id = project_id(&ctx.repository.owner, &ctx.repository.name);
        ops::list_prs(&api, &id).unwrap();

        let reqs = http.requests.lock().unwrap();
        assert_eq!(reqs.len(), 1);
        assert!(
            reqs[0].url.starts_with(
                "http://gitlab.lan:8080/gitlab/api/v4/projects/org%2Fteam%2Fapp/merge_requests"
            ),
            "unexpected GitLab REST URL: {}",
            reqs[0].url
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn gitlab_requires_rest_and_refuses_glab_fallback_for_http_or_subpath_api_roots() {
        assert!(requires_rest_transport("http://gitlab.lan:8080/gitlab"));
        assert!(requires_rest_transport("http://gitlab.lan:8080"));
        assert!(requires_rest_transport("https://gitlab.example.com/gitlab"));
        assert!(!requires_rest_transport("https://gitlab.example.com:8443"));
        assert!(!requires_rest_transport("https://gitlab.com"));

        let ctx = GithubContext {
            workdir: "/nonexistent".into(),
            repository: GithubRepository {
                host: crate::git::forge::ApiAuthority::new("gitlab.lan:8080".into()),
                owner: "org/team".into(),
                name: "app".into(),
            },
            api_root: "http://gitlab.lan:8080/gitlab".into(),
            pr_repository_id: String::new(),
            account: None,
        };
        let err = match GitLabProvider.select(&ctx) {
            Err(err) => err,
            Ok(_) => panic!("custom HTTP/subpath API root without token must not use glab"),
        };
        assert!(
            matches!(err, GithubError::NotAuthenticated { .. }),
            "expected NotAuthenticated, got {err:?}"
        );
        let msg = err.to_ipc_string();
        assert!(msg.contains("http://gitlab.lan:8080/gitlab"), "{msg}");
        assert!(msg.contains("Settings → Accounts"), "{msg}");
    }
}
