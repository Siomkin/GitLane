//! Bitbucket Cloud pull-request provider (GL-141).
//!
//! A [`GithubProvider`] implementation for Bitbucket Cloud, selected by
//! [`super::service`] when the repo's remote is a Bitbucket host. It reuses the
//! provider-neutral `PullRequest*` DTOs and the existing PR list/detail UI
//! unchanged — only the transport and JSON mapping are Bitbucket-specific.
//!
//! Unlike GitLab (which can fall back to the `glab` CLI), Bitbucket ships no
//! first-party CLI, so there is a single transport: the direct REST v2 client in
//! [`transport`], authenticating with a GitLane-owned keychain token (an OAuth
//! access token from GL-139, or an API token stored via GL-132), always sent as
//! Bearer (see [`transport`]). The account's git HTTPS username only locates the
//! token and drives git transport; it is not sent to the REST API. The token is
//! resolved from the keychain immediately before the operation and lives only
//! for the call — it never crosses IPC.
//!
//! The five in-scope actions (list, show + diff, create, merge, approve) live in
//! [`ops`]; out-of-scope PR paths (comments, review threads, close/reopen) return
//! an explicit "not supported yet".

mod dto;
mod ops;
mod transport;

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

use self::transport::RestClient;

/// Provider family key for the OS keychain: Bitbucket tokens (OAuth or an access
/// token) are stored under this provider by GL-132/GL-139, regardless of how the
/// crossing account ref labels its own `provider` field.
const BITBUCKET_PROVIDER: &str = ForgeKind::Bitbucket.key();

pub struct BitbucketProvider;

impl BitbucketProvider {
    /// Resolve the keychain token for the bound account, or an actionable error
    /// when no account is bound or its token is missing. Bitbucket has no CLI
    /// fallback, so a GitLane-owned token is required for any PR operation.
    fn credential(&self, ctx: &GithubContext) -> Result<String, GithubError> {
        let account = ctx
            .account
            .as_ref()
            .ok_or_else(|| no_bitbucket_auth(&ctx.repository.host))?;
        let key = SecretKey::new(BITBUCKET_PROVIDER, &account.host, &account.account_id);
        match KeyringStore::new().get(&key) {
            Ok(Some(token)) => Ok(token),
            Ok(None) => Err(no_bitbucket_auth(&ctx.repository.host)),
            Err(e) => Err(GithubError::CommandFailed(e.into())),
        }
    }

    /// Resolve the credential and run `f` against a REST client with the repo base
    /// path (`repositories/{workspace}/{slug}`). The `UreqTransport` and token
    /// live only for the call.
    fn with_api<T>(
        &self,
        ctx: &GithubContext,
        f: impl FnOnce(&dyn transport::BitbucketApi, &str) -> Result<T, GithubError>,
    ) -> Result<T, GithubError> {
        let token = self.credential(ctx)?;
        let repo = ops::repo_path(&ctx.repository.owner, &ctx.repository.name);
        let http = UreqTransport::new();
        let api = RestClient::new(&http, &ctx.repository.host, &token);
        f(&api, &repo)
    }
}

impl GithubProvider for BitbucketProvider {
    fn identity(&self) -> ForgeIdentity {
        ForgeIdentity {
            key: BITBUCKET_PROVIDER,
            pr_noun: "Bitbucket pull request",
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
        // Pure libgit2 read of the remote URL — no token, no network. Bitbucket
        // Cloud repos are `workspace/repo_slug`, mapped to owner/name.
        let (resolved, workspace, slug) = forge::resolved_bitbucket_repo(workdir).ok_or_else(|| {
            GithubError::CommandFailed(format!(
                "Could not resolve a Bitbucket repository for {workdir}. Check that the repo has a Bitbucket remote."
            ))
        })?;
        // Only Bitbucket Cloud (bitbucket.org) is supported — Server/Data Center
        // has a different REST API and auth. Reject a self-hosted host with a
        // clear message instead of misrouting it to the cloud API (GL-141).
        if !resolved.authority.eq_ignore_ascii_case("bitbucket.org") {
            return Err(GithubError::CommandFailed(format!(
                "GitLane supports Bitbucket Cloud (bitbucket.org); the Bitbucket Server/Data Center host {} isn't supported yet.",
                resolved.authority
            )));
        }
        Ok(ResolvedRepository {
            repository: GithubRepository {
                host: resolved.authority.into(),
                owner: workspace,
                name: slug,
            },
            api_root: resolved.api_root,
            remote_authority: Some(resolved.remote_authority),
        })
    }

    fn list_prs(&self, ctx: &GithubContext) -> Result<Vec<PullRequestSummary>, GithubError> {
        self.with_api(ctx, |api, repo| ops::list_prs(api, repo))
    }

    fn pr_url(&self, ctx: &GithubContext, number: u64) -> Result<String, GithubError> {
        self.with_api(ctx, |api, repo| ops::pr_url(api, repo, number))
    }

    fn pr_detail(
        &self,
        ctx: &GithubContext,
        number: u64,
    ) -> Result<PullRequestDetail, GithubError> {
        self.with_api(ctx, |api, repo| ops::pr_detail(api, repo, number))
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
        // Bitbucket's merge endpoint takes `close_source_branch` and reports no
        // partial outcome, so there is nothing to warn about.
        self.with_api(ctx, |api, repo| {
            ops::merge_pr(api, repo, number, method, after)
        })
        .map(|_| PullRequestMergeOutcome::default())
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
                DraftState::from_draft(input.draft),
            )
        })
    }
}

/// Bitbucket's "no authentication available" error: `NotAuthenticated` (so the
/// UI offers "Fix authentication…") with Bitbucket's own recovery steps. Bitbucket has no CLI; GCM/helper and SSH cover git transport, while PR
/// calls still require a GitLane-owned token from the hidden compatibility path.
pub(super) fn no_bitbucket_auth(host: &str) -> GithubError {
    GithubError::NotAuthenticated {
        host: host.to_string(),
        account: None,
        hint: Some(format!(
            "No Bitbucket PR sign-in found for {host}. Bitbucket has no CLI; GCM/helper or SSH can still handle git transport, but pull requests need an existing GitLane keychain token."
        )),
    }
}

/// Bitbucket answered 401 to a token GitLane sent: the token exists but is
/// expired, revoked, or an app password. Same `NotAuthenticated` kind as
/// [`no_bitbucket_auth`] (so "Fix authentication…" stays), but distinct text.
/// Unlike that message it names API tokens: only someone who already saved a
/// token can reach a 401, so the exact replacement path is the useful answer.
pub(super) fn bitbucket_token_rejected(host: &str) -> GithubError {
    GithubError::NotAuthenticated {
        host: host.to_string(),
        account: None,
        hint: Some(format!(
            "Bitbucket rejected the saved token for {host}. It may be expired, revoked, or an app password. Create an API token with scopes in your Atlassian account, then save it in Settings → Accounts on the Bitbucket remote's credential with \"Try this token for pull requests too\" checked."
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_bitbucket_auth_names_git_transport_fallbacks_not_gh() {
        let msg = no_bitbucket_auth("bitbucket.org").to_ipc_string();
        assert!(msg.contains("no CLI"), "{msg}");
        assert!(msg.contains("GCM/helper or SSH"), "{msg}");
        assert!(msg.contains("keychain token"), "{msg}");
        assert!(
            !msg.contains("API token"),
            "hidden token setup should not be advertised: {msg}"
        );
        assert!(!msg.contains("gh auth"), "must not suggest gh: {msg}");
        assert!(msg.contains("bitbucket.org"), "{msg}");
    }

    #[test]
    fn rejected_token_names_the_replacement_path_not_gh() {
        let msg = bitbucket_token_rejected("bitbucket.org").to_ipc_string();
        assert!(msg.contains("rejected"), "{msg}");
        assert!(msg.contains("API token"), "{msg}");
        assert!(msg.contains("Settings"), "{msg}");
        assert!(msg.contains("bitbucket.org"), "{msg}");
        assert!(!msg.contains("gh auth"), "must not suggest gh: {msg}");
    }
}
