//! Gitea / Forgejo REST API v1 pull-request operations written once against
//! [`GiteaApi`].

use serde_json::json;

use crate::git::forge::{BranchAfterMerge, DraftState};
use crate::git::types::{
    FileDiff, MergeMethod, PrComment, PrCommitList, PrStateAction, PullRequestDetail,
    PullRequestMergeOutcome, PullRequestSummary,
};
use crate::num::u64_from_usize;

use super::super::diff::parse_unified_diff;
use super::super::domain::GithubError;
use super::super::pagination::PR_LIST_LIMIT;
use super::dto::{GiteaComment, GiteaCommit, GiteaPullRequest, GiteaReview, is_wip_title};
use super::pagination::{collect_commit_pages, collect_review_pages, parse_json};
use super::transport::GiteaApi;

/// Build `repos/{owner}/{repo}` with percent-encoded segments.
pub fn repo_path(owner: &str, name: &str) -> String {
    format!(
        "repos/{}/{}",
        crate::percent::encode_component(owner),
        crate::percent::encode_component(name)
    )
}

/// List pull requests across all states (open, closed, merged), newest first.
pub fn list_prs(api: &dyn GiteaApi, repo: &str) -> Result<Vec<PullRequestSummary>, GithubError> {
    let path = format!("{repo}/pulls?state=all&limit={PR_LIST_LIMIT}");
    let raw = api.get("list pull requests", &path)?;
    let prs: Vec<GiteaPullRequest> = parse_json(&raw, "pull request list")?;
    Ok(prs
        .into_iter()
        .map(GiteaPullRequest::into_summary)
        .collect())
}

/// Resolve the pull request's canonical browser URL (read-back before writes).
pub fn pr_url(api: &dyn GiteaApi, repo: &str, number: u64) -> Result<String, GithubError> {
    let raw = api.get("pull request detail", &format!("{repo}/pulls/{number}"))?;
    let pr: GiteaPullRequest = parse_json(&raw, "pull request detail")?;
    Ok(pr.html_url)
}

/// Fetch one pull request's detail, read-only discussion comments, submitted
/// reviews, changed-file list, and commits.
pub fn pr_detail(
    api: &dyn GiteaApi,
    repo: &str,
    number: u64,
) -> Result<PullRequestDetail, GithubError> {
    let raw = api.get("pull request detail", &format!("{repo}/pulls/{number}"))?;
    let pr: GiteaPullRequest = parse_json(&raw, "pull request detail")?;

    let diffs = pr_diff(api, repo, number)?;
    let files: Vec<String> = diffs.iter().map(|d| d.path.clone()).collect();
    let additions: u64 = diffs.iter().map(|d| u64_from_usize(d.add)).sum();
    let deletions: u64 = diffs.iter().map(|d| u64_from_usize(d.del)).sum();

    let comment_list: Vec<PrComment> = optional_secondary(api.get(
        "pull request comments",
        &format!("{repo}/issues/{number}/comments?limit={PR_LIST_LIMIT}"),
    ))?
    .and_then(|body| serde_json::from_str::<Vec<GiteaComment>>(&body).ok())
    .map(|items| items.into_iter().map(GiteaComment::into_comment).collect())
    .unwrap_or_default();

    let reviews = optional_secondary(collect_review_pages::<GiteaReview>(
        api,
        "pull request reviews",
        &format!("{repo}/pulls/{number}/reviews"),
        "pull request reviews",
    ))?
    .map(|items| {
        items
            .into_iter()
            .filter_map(GiteaReview::into_review)
            .collect()
    })
    .unwrap_or_default();

    let commits = optional_secondary(pr_commits(api, repo, number))?
        .map(|list| list.commits)
        .unwrap_or_default();

    Ok(pr.into_detail(files, additions, deletions, comment_list, reviews, commits))
}

/// Degrade non-fatal secondary detail reads (e.g. disabled reviews/comments)
/// to `None` while still surfacing auth or rate-limit failures.
fn optional_secondary<T>(res: Result<T, GithubError>) -> Result<Option<T>, GithubError> {
    match res {
        Ok(value) => Ok(Some(value)),
        Err(err @ (GithubError::NotAuthenticated { .. } | GithubError::RateLimited { .. })) => {
            Err(err)
        }
        Err(_) => Ok(None),
    }
}

/// Paginated commits for a pull request.
pub fn pr_commits(
    api: &dyn GiteaApi,
    repo: &str,
    number: u64,
) -> Result<PrCommitList, GithubError> {
    let (items, truncated) = collect_commit_pages::<GiteaCommit>(
        api,
        "pull request commits",
        &format!("{repo}/pulls/{number}/commits"),
        "pull request commits",
    )?;
    let commits = items.into_iter().map(GiteaCommit::into_commit).collect();
    Ok(PrCommitList { commits, truncated })
}

/// Raw unified diff for a pull request (`GET /pulls/{number}.diff`).
pub fn pr_diff(api: &dyn GiteaApi, repo: &str, number: u64) -> Result<Vec<FileDiff>, GithubError> {
    let patch = api.get_text("pull request diff", &format!("{repo}/pulls/{number}.diff"))?;
    Ok(parse_unified_diff(&patch))
}

/// Open a new pull request and return its browser URL.
pub fn create_pr(
    api: &dyn GiteaApi,
    repo: &str,
    base: &str,
    head: &str,
    title: &str,
    body: &str,
    draft: DraftState,
) -> Result<String, GithubError> {
    if title.trim().is_empty() {
        return Err(GithubError::CommandFailed(
            "A title is required to open a pull request.".to_string(),
        ));
    }
    let effective_title = match draft {
        DraftState::Draft if !is_wip_title(title) => format!("WIP: {title}"),
        _ => title.to_string(),
    };
    let payload = json!({
        "base": base,
        "head": head,
        "title": effective_title,
        "body": body,
    });
    let raw = api.post_json(
        "create pull request",
        &format!("{repo}/pulls"),
        &payload.to_string(),
    )?;
    let created: GiteaPullRequest = parse_json(&raw, "created pull request")?;
    Ok(if created.html_url.trim().is_empty() {
        format!("Opened pull request #{}", created.number)
    } else {
        created.html_url
    })
}

/// Submit a bodyless approval review (`POST /pulls/{number}/reviews`).
pub fn approve_pr(api: &dyn GiteaApi, repo: &str, number: u64) -> Result<String, GithubError> {
    let payload = json!({ "event": "APPROVED" });
    api.post_json(
        "approve pull request",
        &format!("{repo}/pulls/{number}/reviews"),
        &payload.to_string(),
    )?;
    Ok(format!("Approved pull request #{number}."))
}

/// Merge a pull request using `merge`, `squash`, or `rebase`, with optional
/// branch deletion.
pub fn merge_pr(
    api: &dyn GiteaApi,
    repo: &str,
    number: u64,
    method: MergeMethod,
    after: BranchAfterMerge,
) -> Result<PullRequestMergeOutcome, GithubError> {
    let strategy = match method {
        MergeMethod::Merge => "merge",
        MergeMethod::Squash => "squash",
        MergeMethod::Rebase => "rebase",
    };
    let delete_branch = matches!(after, BranchAfterMerge::Delete);
    let payload = json!({
        "Do": strategy,
        "delete_branch_after_merge": delete_branch,
    });
    api.post_json(
        "merge pull request",
        &format!("{repo}/pulls/{number}/merge"),
        &payload.to_string(),
    )?;
    Ok(PullRequestMergeOutcome::default())
}

/// Close or reopen a pull request (`PATCH /pulls/{number}`).
pub fn set_pr_state(
    api: &dyn GiteaApi,
    repo: &str,
    number: u64,
    action: PrStateAction,
) -> Result<String, GithubError> {
    let (next_state, verb) = match action {
        PrStateAction::Close => ("closed", "Closed"),
        PrStateAction::Reopen => ("open", "Reopened"),
        PrStateAction::Ready => {
            return Err(GithubError::CommandFailed(
                "Marking a draft ready isn't supported for Gitea/Forgejo pull requests in GitLane yet."
                    .into(),
            ));
        }
    };
    let payload = json!({ "state": next_state });
    api.patch_json(
        "update pull request state",
        &format!("{repo}/pulls/{number}"),
        &payload.to_string(),
    )?;
    Ok(format!("{verb} pull request #{number}."))
}

#[cfg(test)]
mod tests;
