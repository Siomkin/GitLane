//! Cursor Origin pull-request provider.
//!
//! Selected when the repo remote is `origin.cursor.com`. Shells out to the
//! user's `origin` CLI — structured reads through `origin api`, patch and
//! existing-thread operations through `origin pr`. GitLane never stores or
//! returns Origin tokens.

mod account;
mod capabilities;
mod command;
mod dto;
mod ops;

pub(crate) use account::parse_auth_status;
pub(crate) use capabilities::OriginCapabilities;
pub(crate) use command::probe_origin;

use crate::git::forge;
use crate::git::forge::{BranchAfterMerge, ThreadResolution};
use crate::git::types::{
    FileDiff, GithubAccountRef, MergeMethod, PrCheck, PrCommitList, PrCreateInput, PrStateAction,
    PullRequestDetail, PullRequestMergeOutcome, PullRequestSummary, ReviewThreadList,
};

use super::ForgeKind;
use super::domain::{GithubContext, GithubError, GithubRepository, ResolvedRepository};
use super::service::{ALL_STATE_ACTIONS, ForgeIdentity, GithubProvider, MERGE_OR_SQUASH};
use crate::git::types::ForgeCapabilities;

pub struct OriginProvider;

impl GithubProvider for OriginProvider {
    fn identity(&self) -> ForgeIdentity {
        ForgeIdentity {
            key: ForgeKind::CursorOrigin.key(),
            pr_noun: "Cursor Origin pull request",
            capabilities: ForgeCapabilities {
                create: true,
                merge_methods: MERGE_OR_SQUASH,
                state_actions: ALL_STATE_ACTIONS,
                // `origin pr merge` has no delete-branch flag.
                delete_branch: false,
                stacks: false,
            },
        }
    }

    fn resolve_repository(
        &self,
        workdir: &str,
        _account: Option<&GithubAccountRef>,
    ) -> Result<ResolvedRepository, GithubError> {
        let resolved = forge::resolved_project_for(workdir, forge::ForgeKind::CursorOrigin)
            .ok_or_else(|| {
                GithubError::CommandFailed(format!(
                    "Could not resolve a Cursor Origin repository for {workdir}. Check that the repo has an {} remote.",
                    ForgeKind::CURSOR_ORIGIN_HOST
                ))
            })?;
        let (owner, name) = resolved
            .project
            .split_once('/')
            .filter(|(owner, name)| !owner.is_empty() && !name.is_empty() && !name.contains('/'))
            .ok_or_else(|| GithubError::RepositoryNotFound {
                workdir: workdir.to_string(),
            })?;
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
        ops::list_prs(ctx)
    }

    fn pr_url(&self, ctx: &GithubContext, number: u64) -> Result<String, GithubError> {
        ops::pr_url(ctx, number)
    }

    fn pr_detail(
        &self,
        ctx: &GithubContext,
        number: u64,
    ) -> Result<PullRequestDetail, GithubError> {
        ops::pr_detail(ctx, number)
    }

    fn pr_commits(&self, ctx: &GithubContext, number: u64) -> Result<PrCommitList, GithubError> {
        ops::pr_commits(ctx, number)
    }

    fn pr_diff(&self, ctx: &GithubContext, number: u64) -> Result<Vec<FileDiff>, GithubError> {
        ops::pr_diff(ctx, number)
    }

    fn pr_checks(&self, ctx: &GithubContext, number: u64) -> Result<Vec<PrCheck>, GithubError> {
        ops::pr_checks(ctx, number)
    }

    fn review_threads(
        &self,
        ctx: &GithubContext,
        number: u64,
    ) -> Result<ReviewThreadList, GithubError> {
        ops::review_threads(ctx, number)
    }

    fn set_thread_resolved(
        &self,
        ctx: &GithubContext,
        number: u64,
        thread_id: &str,
        resolution: ThreadResolution,
    ) -> Result<String, GithubError> {
        ops::set_thread_resolved(ctx, number, thread_id, resolution)
    }

    fn merge_pr(
        &self,
        ctx: &GithubContext,
        number: u64,
        method: MergeMethod,
        after: BranchAfterMerge,
    ) -> Result<PullRequestMergeOutcome, GithubError> {
        // Origin has no delete-branch flag; the CLI merge is the whole outcome.
        ops::merge_pr(ctx, number, method, after)
    }

    fn approve_pr(&self, ctx: &GithubContext, number: u64) -> Result<String, GithubError> {
        ops::approve_pr(ctx, number)
    }

    fn create_pr(&self, ctx: &GithubContext, input: &PrCreateInput) -> Result<String, GithubError> {
        ops::create_pr(ctx, input)
    }

    fn set_pr_state(
        &self,
        ctx: &GithubContext,
        number: u64,
        action: PrStateAction,
    ) -> Result<String, GithubError> {
        ops::set_pr_state(ctx, number, action)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unsupported_messages_are_origin_specific() {
        let p = OriginProvider;
        let msg = p.unsupported("Editing").to_ipc_string();
        assert!(msg.contains("Cursor Origin pull request"), "{msg}");
        assert!(!msg.contains("gh auth"), "{msg}");
    }
}
