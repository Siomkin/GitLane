//! Provider selection and the authorised context every forge operation runs in.
//!
//! This is the deep part of the GitHub/GitLab/Bitbucket seam: [`context`] picks
//! the provider from the repository's detected forge, derives the repository's
//! own API authority, and refuses a host/authority mismatch *before* the bound
//! account's token locator reaches any provider. A command holds the resulting
//! `(provider, context)` pair and calls the provider directly — there is no
//! per-operation wrapper here, because a wrapper could only restate the trait
//! (GL-352).

mod authority;
#[cfg(test)]
mod tests;

use authority::validate_repository_authority;

use crate::git::forge::{BranchAfterMerge, ThreadResolution};
use crate::git::types::{
    FileDiff, ForgeCapabilities, GithubAccount, GithubAccountRef, MergeMethod, PrCheck,
    PrCommitList, PrCreateInput, PrReviewerCandidate, PrStack, PrStackMembership, PrStateAction,
    PullRequestDetail, PullRequestMergeOutcome, PullRequestSummary, ReviewThreadList,
};
use crate::git::{forge, forge::ForgeKind};

use super::bitbucket::BitbucketProvider;
use super::domain::{
    GH_PROVIDER, GithubContext, GithubError, NATIVE_PROVIDER, ResolvedRepository,
    normalize_account_ref,
};
use super::gh_provider::GhProvider;
use super::gitea::GiteaProvider;
use super::gitlab::GitLabProvider;
use super::origin::OriginProvider;

/// How a forge names itself, for the dispatch tests and for the refusals its
/// adapter declines with. One method rather than three: every fact here is a
/// constant per adapter, and they are only ever needed together.
pub struct ForgeIdentity {
    /// Provider family key (`gh` / `gitlab` / `bitbucket` / `cursor-origin`). Consumed by the
    /// dispatch tests; the allow keeps non-test builds quiet without dropping
    /// the contract.
    #[cfg_attr(
        not(test),
        expect(dead_code, reason = "read by the forge tests to identify the provider")
    )]
    pub key: &'static str,
    /// What this forge calls a pull request, forge name included, as it should
    /// read in a message to the user ("GitLab merge request"). One field rather
    /// than name-plus-noun: nothing ever needs the two apart.
    pub pr_noun: &'static str,
    /// The pull-request features this adapter implements — the one declaration
    /// `RepoForge.capabilities` carries to the frontend.
    pub capabilities: ForgeCapabilities,
}

/// Merge and squash — what every non-GitHub forge accepts.
pub(in crate::git::forge) const MERGE_OR_SQUASH: &[MergeMethod] =
    &[MergeMethod::Merge, MergeMethod::Squash];
/// Close, reopen and mark ready — the full lifecycle set.
pub(in crate::git::forge) const ALL_STATE_ACTIONS: &[PrStateAction] = &[
    PrStateAction::Close,
    PrStateAction::Reopen,
    PrStateAction::Ready,
];

pub trait GithubProvider {
    fn identity(&self) -> ForgeIdentity;

    /// How this adapter declines an operation its forge has no equivalent for,
    /// or one GitLane has not implemented there yet. The wording lives here so
    /// the twelve GitHub-only methods below need no per-adapter refusal body —
    /// GitLab and Bitbucket used to hand-write ~130 lines of them (GL-354).
    fn unsupported(&self, action: &str) -> GithubError {
        let pr_noun = self.identity().pr_noun;
        GithubError::CommandFailed(format!(
            "{action} isn't supported for {pr_noun}s in GitLane yet."
        ))
    }

    /// Signed-in accounts of this provider's own kind. Only the gh provider has
    /// a gh-shaped account list; GitLab and Bitbucket surface theirs through the
    /// forge-auth / OAuth flows, and the service only ever calls this on gh.
    fn accounts(&self) -> Result<Vec<GithubAccount>, GithubError> {
        Ok(Vec::new())
    }

    fn resolve_repository(
        &self,
        workdir: &str,
        account: Option<&GithubAccountRef>,
    ) -> Result<ResolvedRepository, GithubError>;
    fn list_prs(&self, ctx: &GithubContext) -> Result<Vec<PullRequestSummary>, GithubError>;
    fn pr_detail(&self, ctx: &GithubContext, number: u64)
    -> Result<PullRequestDetail, GithubError>;
    /// The web URL of one pull request and nothing else: the read-back before a
    /// write, which must not fail because the rest of the detail cannot load.
    fn pr_url(&self, ctx: &GithubContext, number: u64) -> Result<String, GithubError>;
    fn pr_commits(&self, ctx: &GithubContext, number: u64) -> Result<PrCommitList, GithubError>;
    fn pr_diff(&self, ctx: &GithubContext, number: u64) -> Result<Vec<FileDiff>, GithubError>;
    fn merge_pr(
        &self,
        ctx: &GithubContext,
        number: u64,
        method: MergeMethod,
        after: BranchAfterMerge,
    ) -> Result<PullRequestMergeOutcome, GithubError>;
    fn approve_pr(&self, ctx: &GithubContext, number: u64) -> Result<String, GithubError>;
    fn create_pr(&self, ctx: &GithubContext, input: &PrCreateInput) -> Result<String, GithubError>;

    // ---- Defaults below have exactly one real GitHub implementation
    // (`GhProvider`). Origin also implements checks, review threads and
    // resolve/reopen, and Gitea/Forgejo checks; GitLab/Bitbucket keep these
    // defaults.
    //
    // Two kinds of default, and the distinction is the point. Where the honest
    // answer on another forge is *"there is nothing here"* the default returns
    // the empty value, so the UI simply omits the section. Where it is *"this
    // cannot be done"* the default refuses — a write that silently did nothing
    // would be indistinguishable from success. ----

    /// CI/build checks for a pull request. Empty where GitLane does not read
    /// them yet, so the Checks tab shows "no checks" rather than an error.
    fn pr_checks(&self, _ctx: &GithubContext, _number: u64) -> Result<Vec<PrCheck>, GithubError> {
        Ok(Vec::new())
    }

    /// The stack `number` belongs to, or `None` when it is not stacked. Stacked
    /// pull requests are a GitHub feature; on a forge without them "this PR is
    /// not in a stack" is simply true, and it keeps the stack card absent
    /// instead of erroring once per pull request.
    fn pr_stack(&self, _ctx: &GithubContext, _number: u64) -> Result<Option<PrStack>, GithubError> {
        Ok(None)
    }

    /// Every stack in the repo, flattened per pull request, for the list badge.
    /// Empty without stacks — same reasoning as [`GithubProvider::pr_stack`].
    fn list_stacks(&self, _ctx: &GithubContext) -> Result<Vec<PrStackMembership>, GithubError> {
        Ok(Vec::new())
    }

    /// Inline review threads. None where GitLane does not read them yet, so the
    /// detail view omits the threads section.
    fn review_threads(
        &self,
        _ctx: &GithubContext,
        _number: u64,
    ) -> Result<ReviewThreadList, GithubError> {
        Ok(ReviewThreadList {
            threads: Vec::new(),
            truncated: false,
        })
    }

    /// People who can be asked to review here. Empty hides the picker rather
    /// than failing the create-PR dialog.
    fn reviewer_candidates(
        &self,
        _ctx: &GithubContext,
    ) -> Result<Vec<PrReviewerCandidate>, GithubError> {
        Ok(Vec::new())
    }

    /// Atomically merge `number` and every unmerged layer below it.
    fn merge_stack(
        &self,
        _ctx: &GithubContext,
        _number: u64,
        _method: MergeMethod,
    ) -> Result<String, GithubError> {
        Err(self.no_stacks("merge"))
    }

    /// Link existing pull requests into a stack, bottom-first.
    fn link_stack(&self, _ctx: &GithubContext, _numbers: &[u64]) -> Result<String, GithubError> {
        Err(self.no_stacks("link"))
    }

    fn set_thread_resolved(
        &self,
        _ctx: &GithubContext,
        _number: u64,
        _thread_id: &str,
        _resolution: ThreadResolution,
    ) -> Result<String, GithubError> {
        Err(self.unsupported("Resolving review threads"))
    }

    fn set_pr_state(
        &self,
        _ctx: &GithubContext,
        _number: u64,
        _action: PrStateAction,
    ) -> Result<String, GithubError> {
        Err(self.unsupported("Closing or reopening"))
    }

    /// Stacks are a GitHub concept with no equivalent elsewhere, so this reads
    /// differently from a not-implemented-yet refusal: there is nothing to add.
    fn no_stacks(&self, verb: &str) -> GithubError {
        let pr_noun = self.identity().pr_noun;
        GithubError::CommandFailed(format!(
            "Stacked pull requests are a GitHub feature; {pr_noun}s have no stack to {verb}."
        ))
    }
}

// The four adapters are unit structs — no state, no configuration — so they
// live as statics and dispatch borrows them for `'static`. That is what lets a
// command hold its `(provider, context)` pair for the length of the operation
// without threading a service instance through.
static GH: GhProvider = GhProvider;
static GITLAB: GitLabProvider = GitLabProvider;
static BITBUCKET: BitbucketProvider = BitbucketProvider;
static GITEA: GiteaProvider = GiteaProvider::gitea();
static FORGEJO: GiteaProvider = GiteaProvider::forgejo();
static ORIGIN: OriginProvider = OriginProvider;

/// Every adapter [`provider_for`] routes to, in the order a message lists them.
/// The unsupported-forge refusal reads its forge list from here, so a new
/// adapter cannot be routed without also being named.
fn pr_providers() -> [&'static dyn GithubProvider; 6] {
    [&GH, &GITLAB, &BITBUCKET, &GITEA, &FORGEJO, &ORIGIN]
}

/// "GitHub pull requests, …, and Cursor Origin pull requests" — the forges
/// GitLane drives pull requests on, built from [`pr_providers`].
pub(in crate::git::forge) fn supported_pr_forges() -> String {
    let nouns: Vec<String> = pr_providers()
        .iter()
        .map(|p| format!("{}s", p.identity().pr_noun))
        .collect();
    match nouns.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{}, and {last}", rest.join(", ")),
        _ => nouns.concat(),
    }
}

/// Signed-in GitHub accounts. Not a dispatched operation: `gh` is the only
/// provider with a gh-shaped account list, and this runs before any repository
/// is known, so there is no forge to select on.
pub fn accounts() -> Result<Vec<GithubAccount>, GithubError> {
    GH.accounts()
}

/// Resolve the provider for a repository and the validated context every
/// operation runs against — the whole point of this module.
///
/// This is where a PR operation is *authorised*: the repository's own remote
/// authority is derived and checked against the chosen account's host before
/// the account's token locator reaches any provider. A caller holds the result
/// and calls the provider directly; there is no per-operation wrapper to keep
/// in sync (GL-352).
pub fn context(
    workdir: &str,
    account: Option<&GithubAccountRef>,
) -> Result<(&'static dyn GithubProvider, GithubContext), GithubError> {
    let account = account.map(normalize_account_ref);
    // Select the provider from the repo's detected forge (including explicit
    // per-remote overrides). An unclassified host dispatches to `gh` only when
    // the caller supplied a bound account (e.g. GitHub Enterprise Server);
    // otherwise it returns `UnsupportedForge`. The account ref never picks a
    // non-GitHub provider — it is validated against the resolved authority below.
    let remote = forge::detect(workdir);
    let provider = match remote.as_ref() {
        Some(_) => provider_for(remote.as_ref())?,
        None if account
            .as_ref()
            .is_some_and(|a| matches!(a.provider.as_str(), GH_PROVIDER | NATIVE_PROVIDER)) =>
        {
            &GH
        }
        None => {
            return Err(GithubError::UnsupportedForge {
                forge: "this host".to_string(),
                host: forge::first_remote_host(workdir).unwrap_or_default(),
            });
        }
    };
    // Repository resolution runs without the selected account. This keeps
    // its token/keychain locator out of every provider until the local
    // remote authority and API root have been proven compatible below.
    let resolved = provider.resolve_repository(workdir, None)?;
    let project = resolved.repository.project();
    let pr_repository_id =
        super::resolution::pr_remote::repository_fingerprint(&resolved.api_root, &project);
    let (repository, api_root) = validate_repository_authority(resolved, account.as_ref())?;
    Ok((
        provider,
        GithubContext {
            workdir: workdir.to_string(),
            repository,
            api_root,
            pr_repository_id,
            account,
        },
    ))
}

/// Choose the provider for the repo's detected remote forge. Recognised PR
/// forges map to their adapters; Gitea/Forgejo/Bitbucket/Cursor Origin return
/// `UnsupportedOnRemote` on the SSH agent build; unclassified or non-PR forges
/// return an explicit `UnsupportedForge` error rather than falling back to `gh`.
pub(in crate::git::forge) fn provider_for(
    remote: Option<&forge::RemoteForge>,
) -> Result<&'static dyn GithubProvider, GithubError> {
    match remote.map(|r| &r.kind) {
        // On a remote repository's server: Bitbucket, Gitea, Forgejo (keychain
        // tokens) and Origin (local CLI session) stay strictly local.
        Some(
            kind @ (ForgeKind::Bitbucket
            | ForgeKind::CursorOrigin
            | ForgeKind::Gitea
            | ForgeKind::Forgejo),
        ) if on_agent() => Err(GithubError::UnsupportedOnRemote {
            forge: kind.label().to_string(),
        }),
        Some(ForgeKind::GitLab) => Ok(&GITLAB),
        Some(ForgeKind::Bitbucket) => Ok(&BITBUCKET),
        Some(ForgeKind::Gitea) => Ok(&GITEA),
        Some(ForgeKind::Forgejo) => Ok(&FORGEJO),
        Some(ForgeKind::CursorOrigin) => Ok(&ORIGIN),
        Some(ForgeKind::GitHub) => Ok(&GH),
        Some(other) => Err(GithubError::UnsupportedForge {
            forge: other.label().to_string(),
            host: remote.map(|r| r.host.clone()).unwrap_or_default(),
        }),
        None => Err(GithubError::UnsupportedForge {
            forge: "this host".to_string(),
            host: String::new(),
        }),
    }
}

/// Whether this is the headless agent on a remote repository's server.
#[cfg(not(test))]
fn on_agent() -> bool {
    !cfg!(feature = "desktop")
}

// Tests flip it to cover both builds from one binary.
#[cfg(test)]
thread_local! {
    pub(in crate::git::forge) static ON_AGENT: std::cell::Cell<bool> =
        const { std::cell::Cell::new(false) };
}
#[cfg(test)]
fn on_agent() -> bool {
    ON_AGENT.with(|c| c.get())
}
