//! Gitea / Forgejo REST API v1 pull-request operations written once against
//! [`GiteaApi`].

use serde::de::DeserializeOwned;
use serde_json::json;

use crate::git::forge::{BranchAfterMerge, DraftState};
use crate::git::types::{
    FileDiff, MergeMethod, PrComment, PrCommit, PrCommitList, PrStateAction, PullRequestDetail,
    PullRequestMergeOutcome, PullRequestSummary,
};
use crate::num::u64_from_usize;

use super::super::diff::parse_unified_diff;
use super::super::domain::GithubError;
use super::super::pagination::PR_LIST_LIMIT;
use super::dto::{GiteaComment, GiteaCommit, GiteaPullRequest, GiteaReview};
use super::transport::GiteaApi;

const COMMITS_PER_PAGE: usize = 50;
const MAX_COMMIT_PAGES: usize = 20;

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
    let prs: Vec<GiteaPullRequest> = parse(&raw, "pull request list")?;
    Ok(prs
        .into_iter()
        .map(GiteaPullRequest::into_summary)
        .collect())
}

/// Resolve the pull request's canonical browser URL (read-back before writes).
pub fn pr_url(api: &dyn GiteaApi, repo: &str, number: u64) -> Result<String, GithubError> {
    let raw = api.get("pull request detail", &format!("{repo}/pulls/{number}"))?;
    let pr: GiteaPullRequest = parse(&raw, "pull request detail")?;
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
    let pr: GiteaPullRequest = parse(&raw, "pull request detail")?;

    let diffs = pr_diff(api, repo, number)?;
    let files: Vec<String> = diffs.iter().map(|d| d.path.clone()).collect();
    let additions: u64 = diffs.iter().map(|d| u64_from_usize(d.add)).sum();
    let deletions: u64 = diffs.iter().map(|d| u64_from_usize(d.del)).sum();

    let comment_list: Vec<PrComment> = api
        .get(
            "pull request comments",
            &format!("{repo}/issues/{number}/comments"),
        )
        .ok()
        .and_then(|body| serde_json::from_str::<Vec<GiteaComment>>(&body).ok())
        .map(|items| items.into_iter().map(GiteaComment::into_comment).collect())
        .unwrap_or_default();

    let reviews = api
        .get(
            "pull request reviews",
            &format!("{repo}/pulls/{number}/reviews"),
        )
        .ok()
        .and_then(|body| serde_json::from_str::<Vec<GiteaReview>>(&body).ok())
        .map(|items| {
            items
                .into_iter()
                .filter_map(GiteaReview::into_review)
                .collect()
        })
        .unwrap_or_default();

    let commits = pr_commits(api, repo, number)
        .map(|list| list.commits)
        .unwrap_or_default();

    Ok(pr.into_detail(files, additions, deletions, comment_list, reviews, commits))
}

/// Paginated commits for a pull request.
pub fn pr_commits(
    api: &dyn GiteaApi,
    repo: &str,
    number: u64,
) -> Result<PrCommitList, GithubError> {
    let mut commits: Vec<PrCommit> = Vec::new();
    let mut truncated = false;

    for page in 1..=MAX_COMMIT_PAGES {
        let path = format!("{repo}/pulls/{number}/commits?page={page}&limit={COMMITS_PER_PAGE}");
        let raw = api.get("pull request commits", &path)?;
        let batch: Vec<GiteaCommit> = parse(&raw, "pull request commits")?;
        let count = batch.len();
        commits.extend(batch.into_iter().map(GiteaCommit::into_commit));
        if count < COMMITS_PER_PAGE {
            break;
        }
        if page == MAX_COMMIT_PAGES {
            truncated = true;
        }
    }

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
    let effective_title = match draft {
        DraftState::Draft
            if !title.trim_start().starts_with("WIP:")
                && !title.trim_start().starts_with("[WIP]") =>
        {
            format!("WIP: {title}")
        }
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
    let created: GiteaPullRequest = parse(&raw, "created pull request")?;
    Ok(created.html_url)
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

fn parse<T: DeserializeOwned>(raw: &str, what: &str) -> Result<T, GithubError> {
    serde_json::from_str(raw)
        .map_err(|err| GithubError::InvalidResponse(format!("Failed to parse {what}: {err}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::forge::gitea::transport::RestClient;
    use crate::git::oauth::http::testing::MockTransport;
    use crate::git::types::{Mergeable, PrState, ReviewState};

    fn sample_pr_json(number: u64, state: &str, merged: bool) -> String {
        json!({
            "number": number,
            "title": "Preserve custom port",
            "body": "Keeps :3000 on links.",
            "state": state,
            "merged": merged,
            "draft": false,
            "mergeable": true,
            "html_url": format!("https://git.example.com:3000/alice/acme/pulls/{number}"),
            "created_at": "2026-12-16T09:00:00Z",
            "comments": 1,
            "user": { "login": "alice", "full_name": "Alice Example" },
            "head": { "ref": "feat/ports" },
            "base": { "ref": "main" }
        })
        .to_string()
    }

    #[test]
    fn lists_and_maps_open_and_merged_pull_requests() {
        let body = format!(
            "[{},{}]",
            sample_pr_json(42, "open", false),
            sample_pr_json(41, "closed", true)
        );
        let http = MockTransport::new(vec![MockTransport::ok(200, &body)]);
        let api = RestClient::new(
            &http,
            "Gitea",
            "https://git.example.com:3000",
            "git.example.com:3000",
            "tok",
        );

        let prs = list_prs(&api, &repo_path("alice", "acme")).unwrap();
        assert_eq!(prs.len(), 2);
        assert_eq!(prs[0].number, 42);
        assert_eq!(prs[0].state, PrState::Open);
        assert_eq!(prs[0].mergeable, Mergeable::Yes);
        assert_eq!(
            prs[0].url,
            "https://git.example.com:3000/alice/acme/pulls/42"
        );
        assert_eq!(prs[1].state, PrState::Merged);
        assert_eq!(prs[1].mergeable, Mergeable::Unset);
    }

    #[test]
    fn detail_loads_flat_comments_reviews_diff_and_commits() {
        let diff = "diff --git a/src/a.rs b/src/a.rs\n--- a/src/a.rs\n+++ b/src/a.rs\n@@ -1 +1,2 @@\n fn a() {}\n+fn b() {}\n";
        let comments = r#"[{"user":{"login":"bob","full_name":"Bob"},"body":"Looks good","created_at":"2026-12-16T09:10:00Z"}]"#;
        let reviews = r#"[{"user":{"login":"bob","full_name":"Bob"},"state":"APPROVED"}]"#;
        let commits = r#"[{"sha":"abc123","commit":{"message":"Fix port\n\ndetails","author":{"name":"Alice","date":"2026-12-16T08:00:00Z"},"verification":{"verified":true}},"author":{"login":"alice"}}]"#;

        let http = MockTransport::new(vec![
            MockTransport::ok(200, &sample_pr_json(42, "open", false)),
            MockTransport::ok(200, diff),
            MockTransport::ok(200, comments),
            MockTransport::ok(200, reviews),
            MockTransport::ok(200, commits),
        ]);
        let api = RestClient::new(
            &http,
            "Gitea",
            "http://git.lan:3000/git",
            "git.lan:3000",
            "tok",
        );

        let detail = pr_detail(&api, &repo_path("alice", "acme"), 42).unwrap();
        assert_eq!(detail.files, vec!["src/a.rs"]);
        assert_eq!(detail.additions, 1);
        assert_eq!(detail.comment_list.len(), 1);
        assert_eq!(detail.comment_list[0].body, "Looks good");
        assert_eq!(detail.reviews.len(), 1);
        assert_eq!(detail.reviews[0].state, ReviewState::Approved);
        assert_eq!(detail.commits.len(), 1);
        assert_eq!(detail.commits[0].headline, "Fix port");
        assert!(detail.commits[0].verified);
    }

    #[test]
    fn create_merge_approve_and_close_send_expected_payloads() {
        let http = MockTransport::new(vec![
            MockTransport::ok(201, &sample_pr_json(50, "open", false)),
            MockTransport::ok(200, r#"{"id":1}"#),
            MockTransport::ok(200, ""),
            MockTransport::ok(200, &sample_pr_json(50, "closed", false)),
        ]);
        let api = RestClient::new(
            &http,
            "Forgejo",
            "https://code.example.com:8443",
            "code.example.com:8443",
            "tok",
        );
        let repo = repo_path("alice", "acme");

        let url = create_pr(
            &api,
            &repo,
            "main",
            "feat/x",
            "Add x",
            "desc",
            DraftState::Draft,
        )
        .unwrap();
        assert_eq!(url, "https://git.example.com:3000/alice/acme/pulls/50");
        approve_pr(&api, &repo, 50).unwrap();
        merge_pr(
            &api,
            &repo,
            50,
            MergeMethod::Squash,
            BranchAfterMerge::Delete,
        )
        .unwrap();
        set_pr_state(&api, &repo, 50, PrStateAction::Close).unwrap();

        let reqs = http.requests.lock().unwrap();
        assert_eq!(reqs.len(), 4);
        assert!(reqs[0].body.as_deref().unwrap().contains("WIP: Add x"));
        assert!(reqs[1].body.as_deref().unwrap().contains("APPROVED"));
        assert!(
            reqs[2]
                .body
                .as_deref()
                .unwrap()
                .contains(r#""Do":"squash""#)
        );
        assert!(
            reqs[2]
                .body
                .as_deref()
                .unwrap()
                .contains(r#""delete_branch_after_merge":true"#)
        );
        assert_eq!(reqs[3].method, "PATCH");
        assert!(
            reqs[3]
                .body
                .as_deref()
                .unwrap()
                .contains(r#""state":"closed""#)
        );
    }
}
