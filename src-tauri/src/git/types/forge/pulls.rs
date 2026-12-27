//! Pull requests as the list, the detail pane and a finished merge report them.

use serde::Serialize;

use super::{Mergeable, PrAuthor, PrComment, PrCommit, PrLabel, PrReview, PrState};

/// A pull request as shown in the PRs list; the frontend lowercases the state
/// for the UI.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestSummary {
    pub number: u64,
    pub title: String,
    pub state: PrState,
    pub head_ref: String,
    /// The head commit as the forge reports it: Bitbucket abbreviates it, and it
    /// is empty when the forge sent none. Tells a local branch that is the PR's
    /// from one that only shares its name.
    pub head_oid: String,
    pub base_ref: String,
    pub author: PrAuthor,
    /// ISO-8601 creation timestamp; the frontend renders a relative age.
    pub created_at: String,
    /// ISO-8601 time of the last activity, reviews and comments included; empty
    /// when the forge sent none. Lets the frontend reload a cached detail that
    /// no other field here shows as changed.
    pub updated_at: String,
    pub additions: u64,
    pub deletions: u64,
    pub changed_files: u64,
    pub is_draft: bool,
    pub url: String,
    /// gh mergeability verdict — see [`Mergeable`]. Lets the frontend
    /// invalidate a cached detail when it flips to a definitive value.
    pub mergeable: Mergeable,
}

/// Outcome of a merge that succeeded. The merge itself is reported by the
/// command resolving; this carries what the provider could not finish, so a
/// half-done request never lands silently.
///
/// `undeleted_branch` is the head branch's name when `delete_branch` was asked
/// for and the branch still exists afterwards (protected branch, insufficient
/// permission). `None` covers both "not asked for" and "done" — the check is
/// deliberately quiet when it cannot tell, so it never raises a false alarm.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestMergeOutcome {
    pub undeleted_branch: Option<String>,
}

/// Full pull-request detail for the center pane (body, files, checks).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestDetail {
    pub number: u64,
    pub title: String,
    pub state: PrState,
    pub head_ref: String,
    /// See [`PullRequestSummary::head_oid`].
    pub head_oid: String,
    pub base_ref: String,
    pub author: PrAuthor,
    pub created_at: String,
    /// See [`PullRequestSummary::updated_at`].
    pub updated_at: String,
    pub additions: u64,
    pub deletions: u64,
    pub changed_files: u64,
    pub is_draft: bool,
    pub url: String,
    /// Markdown body of the PR.
    pub body: String,
    pub comments: u64,
    pub files: Vec<String>,
    /// Discussion comments in order (the `comments` field above is just the count).
    pub comment_list: Vec<PrComment>,
    /// gh mergeability verdict — same value set as
    /// [`PullRequestSummary`]'s (see [`Mergeable`]). Drives whether the merge
    /// button is offered.
    pub mergeable: Mergeable,
    /// Requested reviewers still pending (users + teams, by login/slug).
    pub reviewers: Vec<PrAuthor>,
    /// Submitted reviews (one per submission; the frontend dedupes to latest).
    pub reviews: Vec<PrReview>,
    pub assignees: Vec<PrAuthor>,
    pub labels: Vec<PrLabel>,
    /// Milestone title, when one is set.
    pub milestone: Option<String>,
    /// Commits included in the PR, in GitHub's order (oldest → newest).
    pub commits: Vec<PrCommit>,
}
