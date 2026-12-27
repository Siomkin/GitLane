//! PR list / detail / checks reads over `gh pr` (the fast projections).

use super::super::bounded_output::CliError;
use super::super::cli::{repo_selector, run_gh};
use super::super::domain::GithubRepository;
use super::super::dto::{
    GhAuthor, GhChecksOnly, GhComment, GhCommit, GhPrDetail, GhPrSummary, GhReviewer,
};
use super::super::pagination::PR_LIST_LIMIT;
use super::target_repository;
use crate::git::types::{PrCheck, PrLabel, PrReview, PullRequestDetail, PullRequestSummary};
use crate::num::u64_from_usize;

// `mergeable` rides the same GraphQL query (no extra round-trip); GitHub may
// report "UNKNOWN" until it computes mergeability, which the frontend tolerates.
const PR_LIST_FIELDS: &str = "number,title,state,headRefName,headRefOid,baseRefName,author,createdAt,updatedAt,additions,deletions,changedFiles,isDraft,url,mergeable";

// `statusCheckRollup` is deliberately excluded — it's the slowest field (extra
// API round-trips) and is fetched lazily via `pr_checks` only when needed.
// `commits` is loaded here for a fast first paint of the Commits tab, but it is
// capped by GitHub's projection limit and has no signature data — so the tab
// replaces it with the full, verified, paginated list from [`pr_commits`].
const PR_VIEW_FIELDS: &str = "number,title,state,headRefName,headRefOid,baseRefName,author,createdAt,updatedAt,additions,deletions,changedFiles,isDraft,url,body,comments,files,mergeable,reviewRequests,reviews,assignees,labels,milestone,commits";

/// List pull requests (all states, most recent [`PR_LIST_LIMIT`]) for the repo at `workdir`.
pub fn list_prs(
    workdir: &str,
    repository: &GithubRepository,
    token: Option<&str>,
) -> Result<Vec<PullRequestSummary>, CliError> {
    let repo = repo_selector(repository);
    let limit = PR_LIST_LIMIT.to_string();
    let args = target_repository(
        vec![
            "pr",
            "list",
            "--state",
            "all",
            "--limit",
            &limit,
            "--json",
            PR_LIST_FIELDS,
        ],
        &repo,
    );
    let raw = run_gh(workdir, &args, token)?;
    let parsed: Vec<GhPrSummary> = serde_json::from_str(&raw)
        .map_err(|e| format!("failed to parse gh pr list output: {e}"))?;
    Ok(parsed
        .into_iter()
        .map(|p| PullRequestSummary {
            number: p.number,
            title: p.title,
            state: p.state.into(),
            head_ref: p.head_ref_name,
            head_oid: p.head_ref_oid,
            base_ref: p.base_ref_name,
            author: p.author.into_author(),
            created_at: p.created_at,
            updated_at: p.updated_at,
            additions: p.additions,
            deletions: p.deletions,
            changed_files: p.changed_files,
            is_draft: p.is_draft,
            url: p.url,
            mergeable: p.mergeable.into(),
        })
        .collect())
}

/// Fetch detail (body, files, comment count) for one pull request. Checks are
/// fetched separately via [`pr_checks`] so this stays fast.
pub fn pr_url(
    workdir: &str,
    repository: &GithubRepository,
    number: u64,
    token: Option<&str>,
) -> Result<String, CliError> {
    #[derive(serde::Deserialize)]
    struct GhPrUrl {
        url: String,
    }
    let num = number.to_string();
    let repo = repo_selector(repository);
    let args = target_repository(vec!["pr", "view", num.as_str(), "--json", "url"], &repo);
    let raw = run_gh(workdir, &args, token)?;
    let pr: GhPrUrl = serde_json::from_str(&raw)
        .map_err(|e| format!("failed to parse gh pr view output: {e}"))?;
    Ok(pr.url)
}

pub fn pr_detail(
    workdir: &str,
    repository: &GithubRepository,
    number: u64,
    token: Option<&str>,
) -> Result<PullRequestDetail, CliError> {
    let num = number.to_string();
    let repo = repo_selector(repository);
    let args = target_repository(
        vec!["pr", "view", num.as_str(), "--json", PR_VIEW_FIELDS],
        &repo,
    );
    let raw = run_gh(workdir, &args, token)?;
    let p: GhPrDetail = serde_json::from_str(&raw)
        .map_err(|e| format!("failed to parse gh pr view output: {e}"))?;
    Ok(PullRequestDetail {
        number: p.number,
        title: p.title,
        state: p.state.into(),
        head_ref: p.head_ref_name,
        head_oid: p.head_ref_oid,
        base_ref: p.base_ref_name,
        author: p.author.into_author(),
        created_at: p.created_at,
        updated_at: p.updated_at,
        additions: p.additions,
        deletions: p.deletions,
        changed_files: p.changed_files,
        is_draft: p.is_draft,
        url: p.url,
        body: p.body,
        comments: u64_from_usize(p.comments.len()),
        files: p.files.into_iter().map(|f| f.path).collect(),
        comment_list: p
            .comments
            .into_iter()
            .map(GhComment::into_comment)
            .collect(),
        mergeable: p.mergeable.into(),
        reviewers: p
            .review_requests
            .into_iter()
            .map(GhReviewer::into_author)
            .collect(),
        reviews: p
            .reviews
            .into_iter()
            .map(|r| PrReview {
                author: r.author.into_author(),
                state: r.state.into(),
            })
            .collect(),
        assignees: p.assignees.into_iter().map(GhAuthor::into_author).collect(),
        labels: p
            .labels
            .into_iter()
            .map(|l| PrLabel {
                name: l.name,
                color: l.color,
            })
            .collect(),
        milestone: p.milestone.map(|m| m.title).filter(|s| !s.is_empty()),
        commits: p.commits.into_iter().map(GhCommit::into_commit).collect(),
    })
}

/// Fetch just the CI/status checks for a PR (the slow `statusCheckRollup`
/// field), loaded lazily when the Checks tab is opened.
pub fn pr_checks(
    workdir: &str,
    repository: &GithubRepository,
    number: u64,
    token: Option<&str>,
) -> Result<Vec<PrCheck>, CliError> {
    let num = number.to_string();
    let repo = repo_selector(repository);
    let args = target_repository(
        vec!["pr", "view", num.as_str(), "--json", "statusCheckRollup"],
        &repo,
    );
    let raw = run_gh(workdir, &args, token)?;
    let parsed: GhChecksOnly = serde_json::from_str(&raw)
        .map_err(|e| format!("failed to parse gh pr checks output: {e}"))?;
    Ok(parsed
        .status_check_rollup
        .iter()
        .map(|c| PrCheck {
            name: c.name(),
            state: c.status(),
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn list_and_detail_report_the_same_url_head_and_activity() {
        for fields in [PR_LIST_FIELDS, PR_VIEW_FIELDS] {
            assert!(fields.split(',').any(|field| field == "url"));
            assert!(fields.split(',').any(|field| field == "headRefOid"));
            assert!(fields.split(',').any(|field| field == "updatedAt"));
        }
        let json = r#"{
            "number": 7, "title": "T", "state": "OPEN", "headRefName": "s", "headRefOid": "abc123", "baseRefName": "t",
            "author": {"login": "ada"}, "createdAt": "", "updatedAt": "2026-01-02T00:00:00Z", "additions": 0, "deletions": 0,
            "changedFiles": 0, "isDraft": false, "url": "https://github.com/acme/app/pull/7"
        }"#;
        let summary: GhPrSummary = serde_json::from_str(json).unwrap();
        let detail: GhPrDetail = serde_json::from_str(json).unwrap();
        assert_eq!(summary.url, detail.url);
        assert_eq!(summary.head_ref_oid, "abc123");
        assert_eq!(detail.head_ref_oid, "abc123");
        assert_eq!(summary.updated_at, "2026-01-02T00:00:00Z");
        assert_eq!(detail.updated_at, summary.updated_at);
    }
}
