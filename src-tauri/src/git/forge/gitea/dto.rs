//! Gitea / Forgejo REST API v1 response shapes and pure conversions to the
//! shared [`crate::git::types`] pull-request DTOs.

use serde::Deserialize;

use crate::git::types::{
    Mergeable, PrAuthor, PrComment, PrCommit, PrLabel, PrReview, PrState, PullRequestDetail,
    PullRequestSummary, ReviewState,
};

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaUser {
    #[serde(default)]
    pub login: String,
    #[serde(default)]
    pub full_name: String,
}

impl GiteaUser {
    pub fn into_author(self) -> PrAuthor {
        let name = if self.full_name.trim().is_empty() {
            self.login.clone()
        } else {
            self.full_name
        };
        PrAuthor {
            login: self.login,
            name,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaBranchRef {
    #[serde(default, rename = "ref")]
    pub ref_name: String,
    #[serde(default)]
    pub sha: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaLabel {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub color: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaMilestone {
    #[serde(default)]
    pub title: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaPullRequest {
    pub number: u64,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub merged: bool,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub mergeable: Option<bool>,
    #[serde(default)]
    pub html_url: String,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub comments: u64,
    #[serde(default)]
    pub additions: Option<u64>,
    #[serde(default)]
    pub deletions: Option<u64>,
    #[serde(default)]
    pub changed_files: Option<u64>,
    #[serde(default)]
    pub user: Option<GiteaUser>,
    #[serde(default)]
    pub head: Option<GiteaBranchRef>,
    #[serde(default)]
    pub base: Option<GiteaBranchRef>,
    #[serde(default)]
    pub assignees: Option<Vec<GiteaUser>>,
    #[serde(default)]
    pub requested_reviewers: Option<Vec<GiteaUser>>,
    #[serde(default)]
    pub labels: Option<Vec<GiteaLabel>>,
    #[serde(default)]
    pub milestone: Option<GiteaMilestone>,
}

impl GiteaPullRequest {
    fn pr_state(&self) -> PrState {
        if self.merged {
            return PrState::Merged;
        }
        match self.state.to_ascii_lowercase().as_str() {
            "open" => PrState::Open,
            "closed" => PrState::Closed,
            other => PrState::from(other.to_ascii_uppercase()),
        }
    }

    fn mergeable_state(&self) -> Mergeable {
        if self.merged || self.state.eq_ignore_ascii_case("closed") {
            return Mergeable::Unset;
        }
        match self.mergeable {
            Some(true) => Mergeable::Yes,
            Some(false) => Mergeable::Conflicting,
            None => Mergeable::Unknown,
        }
    }

    fn is_draft_pr(&self) -> bool {
        self.draft || is_wip_title(&self.title)
    }

    pub fn into_summary(self) -> PullRequestSummary {
        let state = self.pr_state();
        let mergeable = self.mergeable_state();
        let is_draft = self.is_draft_pr();
        let (head_ref, head_oid) = self.head.map(|b| (b.ref_name, b.sha)).unwrap_or_default();
        PullRequestSummary {
            number: self.number,
            title: self.title,
            state,
            head_ref,
            head_oid,
            base_ref: self.base.map(|b| b.ref_name).unwrap_or_default(),
            author: self.user.map(GiteaUser::into_author).unwrap_or(PrAuthor {
                login: String::new(),
                name: String::new(),
            }),
            created_at: self.created_at.unwrap_or_default(),
            updated_at: self.updated_at.unwrap_or_default(),
            additions: self.additions.unwrap_or(0),
            deletions: self.deletions.unwrap_or(0),
            changed_files: self.changed_files.unwrap_or(0),
            is_draft,
            url: self.html_url,
            mergeable,
        }
    }

    pub fn into_detail(
        self,
        files: Vec<String>,
        additions: u64,
        deletions: u64,
        comment_list: Vec<PrComment>,
        reviews: Vec<PrReview>,
        commits: Vec<PrCommit>,
    ) -> PullRequestDetail {
        let state = self.pr_state();
        let mergeable = self.mergeable_state();
        let is_draft = self.is_draft_pr();
        let changed_files = self
            .changed_files
            .unwrap_or_else(|| crate::num::u64_from_usize(files.len()));
        let comment_count = self
            .comments
            .max(crate::num::u64_from_usize(comment_list.len()));

        let (head_ref, head_oid) = self.head.map(|b| (b.ref_name, b.sha)).unwrap_or_default();
        PullRequestDetail {
            number: self.number,
            title: self.title,
            state,
            head_ref,
            head_oid,
            base_ref: self.base.map(|b| b.ref_name).unwrap_or_default(),
            author: self.user.map(GiteaUser::into_author).unwrap_or(PrAuthor {
                login: String::new(),
                name: String::new(),
            }),
            created_at: self.created_at.unwrap_or_default(),
            updated_at: self.updated_at.unwrap_or_default(),
            additions: self.additions.unwrap_or(additions),
            deletions: self.deletions.unwrap_or(deletions),
            changed_files,
            is_draft,
            url: self.html_url,
            body: self.body.unwrap_or_default(),
            comments: comment_count,
            files,
            comment_list,
            mergeable,
            reviewers: self
                .requested_reviewers
                .unwrap_or_default()
                .into_iter()
                .map(GiteaUser::into_author)
                .collect(),
            reviews,
            assignees: self
                .assignees
                .unwrap_or_default()
                .into_iter()
                .map(GiteaUser::into_author)
                .collect(),
            labels: self
                .labels
                .unwrap_or_default()
                .into_iter()
                .map(|l| PrLabel {
                    name: l.name,
                    color: l.color.trim_start_matches('#').to_string(),
                })
                .collect(),
            milestone: self
                .milestone
                .map(|m| m.title)
                .filter(|t| !t.trim().is_empty()),
            commits,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaComment {
    #[serde(default)]
    pub user: Option<GiteaUser>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub created_at: Option<String>,
}

impl GiteaComment {
    pub fn into_comment(self) -> PrComment {
        PrComment {
            author: self.user.map(GiteaUser::into_author).unwrap_or(PrAuthor {
                login: String::new(),
                name: String::new(),
            }),
            body: self.body,
            created_at: self.created_at.unwrap_or_default(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaReview {
    #[serde(default)]
    pub user: Option<GiteaUser>,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub dismissed: bool,
}

impl GiteaReview {
    pub fn into_review(self) -> Option<PrReview> {
        let upper = self.state.to_ascii_uppercase();
        if matches!(upper.as_str(), "PENDING" | "REQUEST_REVIEW" | "") {
            return None;
        }
        // Gitea/Forgejo preserves `"state": "APPROVED"` on dismissed reviews
        // and marks dismissal via `"dismissed": true`.
        let state = if self.dismissed {
            ReviewState::Dismissed
        } else {
            match upper.as_str() {
                "APPROVED" => ReviewState::Approved,
                "REQUEST_CHANGES" | "CHANGES_REQUESTED" => ReviewState::ChangesRequested,
                "COMMENT" | "COMMENTED" => ReviewState::Commented,
                "DISMISSED" => ReviewState::Dismissed,
                other => ReviewState::from(other),
            }
        };
        Some(PrReview {
            author: self.user.map(GiteaUser::into_author).unwrap_or(PrAuthor {
                login: String::new(),
                name: String::new(),
            }),
            state,
        })
    }
}

/// Whether a PR title already carries Gitea/Forgejo's `WIP:` / `[WIP]` draft
/// prefix (case-insensitive, ignoring leading whitespace).
pub(super) fn is_wip_title(title: &str) -> bool {
    let trimmed = title.trim_start();
    trimmed
        .get(..4)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case("wip:"))
        || trimmed
            .get(..5)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("[wip]"))
}

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaCommit {
    #[serde(default)]
    pub sha: String,
    #[serde(default)]
    pub commit: Option<GiteaCommitInner>,
    #[serde(default)]
    pub author: Option<GiteaUser>,
    #[serde(default)]
    pub created: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaCommitInner {
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub author: Option<GiteaCommitSig>,
    #[serde(default)]
    pub verification: Option<GiteaVerification>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaCommitSig {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub date: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GiteaVerification {
    #[serde(default)]
    pub verified: bool,
}

impl GiteaCommit {
    pub fn into_commit(self) -> PrCommit {
        let (headline, sig_name, sig_date, verified) = match self.commit {
            Some(inner) => {
                let headline = inner
                    .message
                    .lines()
                    .next()
                    .unwrap_or_default()
                    .trim()
                    .to_string();
                let (name, date) = match inner.author {
                    Some(sig) => (sig.name, sig.date),
                    None => (String::new(), String::new()),
                };
                let verified = inner.verification.is_some_and(|v| v.verified);
                (headline, name, date, verified)
            }
            None => (String::new(), String::new(), String::new(), false),
        };
        let author_login = self
            .author
            .as_ref()
            .map(|u| u.login.clone())
            .unwrap_or_default();
        let author_name = if !sig_name.trim().is_empty() {
            sig_name
        } else {
            self.author
                .map(GiteaUser::into_author)
                .map(|a| a.name)
                .unwrap_or_else(|| author_login.clone())
        };
        let authored_date = if !sig_date.is_empty() {
            sig_date
        } else {
            self.created
        };
        PrCommit {
            oid: self.sha,
            headline,
            authored_date,
            author_name,
            author_login,
            verified,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::GiteaPullRequest;

    #[test]
    fn a_pr_summary_carries_its_head_commit() {
        let pr: GiteaPullRequest =
            serde_json::from_str(r#"{"number":7,"head":{"ref":"feat","sha":"abc123"}}"#).unwrap();
        let summary = pr.into_summary();
        assert_eq!(
            (summary.head_ref.as_str(), summary.head_oid.as_str()),
            ("feat", "abc123")
        );
    }
}
