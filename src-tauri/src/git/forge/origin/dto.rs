use crate::num::u64_from_usize;
use serde::Deserialize;

use super::super::ForgeKind;
use super::super::domain::GithubError;
use crate::git::types::{
    Mergeable, PrAuthor, PrComment, PrCommit, PrReview, PrState, PullRequestDetail,
    PullRequestSummary,
};

mod checks;
mod reviews;
mod threads;
pub(super) use checks::OriginCheck;
pub(super) use reviews::{OriginReview, OriginReviewList};
pub(super) use threads::{OriginThread, OriginThreadList};

pub(super) fn parse_pr_number(raw: &str) -> Result<u64, GithubError> {
    let trimmed = raw.trim();
    trimmed.parse::<u64>().map_err(|_| {
        GithubError::InvalidResponse(format!("Invalid Origin pull request number: {raw}"))
    })
}

fn deserialize_pr_number<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<u64, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Num {
        N(u64),
        S(String),
    }
    match Num::deserialize(deserializer)? {
        Num::N(n) => Ok(n),
        Num::S(s) => {
            parse_pr_number(&s).map_err(|err| serde::de::Error::custom(err.to_ipc_string()))
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OriginActor {
    #[serde(default)]
    user: Option<OriginUser>,
    #[serde(default)]
    email: String,
    #[serde(default)]
    login: String,
    #[serde(default)]
    id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OriginUser {
    #[serde(default)]
    id: String,
    #[serde(default)]
    email: String,
}

impl OriginActor {
    fn into_author(self) -> PrAuthor {
        let nested = self.user.as_ref().and_then(|u| {
            if !u.email.is_empty() {
                Some(u.email.clone())
            } else if !u.id.is_empty() {
                Some(u.id.clone())
            } else {
                None
            }
        });
        let login = nested
            .or_else(|| (!self.email.is_empty()).then(|| self.email.clone()))
            .or_else(|| (!self.login.is_empty()).then(|| self.login.clone()))
            .or_else(|| (!self.id.is_empty()).then(|| self.id.clone()))
            .unwrap_or_default();
        PrAuthor {
            name: login.clone(),
            login,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OriginRef {
    #[serde(default)]
    r#ref: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OriginPull {
    #[serde(deserialize_with = "deserialize_pr_number")]
    number: u64,
    #[serde(default)]
    title: String,
    #[serde(default, alias = "status")]
    state: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    merged: bool,
    #[serde(default)]
    body: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    author: Option<OriginActor>,
    #[serde(default)]
    created_at: String,
    #[serde(default)]
    additions: u64,
    #[serde(default)]
    deletions: u64,
    #[serde(default)]
    changed_files: u64,
    #[serde(default)]
    head: Option<OriginRef>,
    #[serde(default)]
    base: Option<OriginRef>,
    #[serde(default)]
    html_url: String,
    #[serde(default)]
    url: String,
}

impl OriginPull {
    /// Known states map explicitly; anything else passes through uppercased as
    /// `Other`, like GitLab and Bitbucket, so an unrecognised state is never
    /// listed as Open or offered Merge/Close.
    fn state(&self) -> PrState {
        if self.merged {
            return PrState::Merged;
        }
        match self.state.to_ascii_lowercase().as_str() {
            "merged" => PrState::Merged,
            "closed" => PrState::Closed,
            "open" => PrState::Open,
            _ => PrState::Other(self.state.to_ascii_uppercase()),
        }
    }

    fn web_url(&self, owner: &str, name: &str) -> String {
        if !self.html_url.is_empty() {
            return self.html_url.clone();
        }
        if !self.url.is_empty() && self.url.starts_with("http") {
            return self.url.clone();
        }
        format!(
            "{}/{owner}/{name}/pull/{}",
            ForgeKind::CURSOR_ORIGIN_WEB_ROOT,
            self.number
        )
    }

    fn author(&self) -> PrAuthor {
        self.author
            .clone()
            .map(OriginActor::into_author)
            .unwrap_or(PrAuthor {
                login: String::new(),
                name: String::new(),
            })
    }

    pub(super) fn into_summary(self, owner: &str, name: &str) -> PullRequestSummary {
        PullRequestSummary {
            number: self.number,
            title: self.title.clone(),
            state: self.state(),
            head_ref: self
                .head
                .as_ref()
                .map(|h| h.r#ref.clone())
                .unwrap_or_default(),
            base_ref: self
                .base
                .as_ref()
                .map(|b| b.r#ref.clone())
                .unwrap_or_default(),
            author: self.author(),
            created_at: self.created_at.clone(),
            additions: self.additions,
            deletions: self.deletions,
            changed_files: self.changed_files,
            is_draft: self.draft,
            url: self.web_url(owner, name),
            mergeable: Mergeable::Unset,
        }
    }

    pub(super) fn into_detail(
        self,
        owner: &str,
        name: &str,
        files: Vec<String>,
        comments: Vec<PrComment>,
        reviews: Vec<PrReview>,
    ) -> PullRequestDetail {
        let body = if self.body.is_empty() {
            self.description.clone()
        } else {
            self.body.clone()
        };
        PullRequestDetail {
            number: self.number,
            title: self.title.clone(),
            state: self.state(),
            head_ref: self
                .head
                .as_ref()
                .map(|h| h.r#ref.clone())
                .unwrap_or_default(),
            base_ref: self
                .base
                .as_ref()
                .map(|b| b.r#ref.clone())
                .unwrap_or_default(),
            author: self.author(),
            created_at: self.created_at.clone(),
            additions: self.additions,
            deletions: self.deletions,
            changed_files: self.changed_files.max(u64_from_usize(files.len())),
            is_draft: self.draft,
            url: self.web_url(owner, name),
            body,
            comments: u64_from_usize(comments.len()),
            files,
            comment_list: comments,
            mergeable: Mergeable::Unset,
            reviewers: Vec::new(),
            reviews,
            assignees: Vec::new(),
            labels: Vec::new(),
            milestone: None,
            commits: Vec::new(),
        }
    }
}

#[derive(Debug, Deserialize)]
pub(super) struct OriginPullList {
    /// Origin's REST list is `{ "pullRequests": [...] }`; keep `pulls` for a
    /// GitHub-shaped payload. No default: any other object must fail to parse
    /// instead of silently yielding [].
    #[serde(alias = "pullRequests")]
    pub(super) pulls: Vec<OriginPull>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum OriginCommentAuthor {
    Actor(OriginActor),
    Login(String),
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OriginComment {
    #[serde(default, alias = "description", alias = "text")]
    body: String,
    #[serde(default, alias = "authorId")]
    author: Option<OriginCommentAuthor>,
    #[serde(default)]
    created_at: String,
}

impl OriginComment {
    pub(super) fn into_comment(self) -> PrComment {
        let author = match self.author {
            Some(OriginCommentAuthor::Actor(actor)) => actor.into_author(),
            Some(OriginCommentAuthor::Login(login)) => PrAuthor {
                name: login.clone(),
                login,
            },
            None => PrAuthor {
                login: String::new(),
                name: String::new(),
            },
        };
        PrComment {
            author,
            body: self.body,
            created_at: self.created_at,
        }
    }
}

#[derive(Debug, Deserialize)]
pub(super) struct OriginCommentList {
    /// `origin pr view --json comments` is `{ "comments": [...] }`. No default:
    /// a REST wrapper like `{ "pullRequest": ... }` must fail to parse instead
    /// of silently yielding [].
    #[serde(alias = "discussionComments")]
    pub(super) comments: Vec<OriginComment>,
}

#[derive(Debug, Deserialize)]
pub(super) struct OriginCommit {
    #[serde(default)]
    sha: String,
    #[serde(default)]
    commit: Option<OriginCommitBody>,
}

#[derive(Debug, Deserialize)]
struct OriginCommitBody {
    #[serde(default)]
    message: String,
    #[serde(default)]
    author: Option<OriginCommitAuthor>,
}

#[derive(Debug, Deserialize)]
struct OriginCommitAuthor {
    #[serde(default)]
    name: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    date: String,
}

impl OriginCommit {
    pub(super) fn into_commit(self) -> PrCommit {
        let body = self.commit.unwrap_or(OriginCommitBody {
            message: String::new(),
            author: None,
        });
        let headline = body.message.lines().next().unwrap_or("").to_string();
        let author = body.author.unwrap_or(OriginCommitAuthor {
            name: String::new(),
            email: String::new(),
            date: String::new(),
        });
        PrCommit {
            oid: self.sha,
            headline,
            authored_date: author.date,
            author_name: author.name,
            author_login: author.email,
            verified: false,
        }
    }
}

#[derive(Debug, Deserialize)]
pub(super) struct OriginCommitList {
    /// Origin's REST commits endpoint is `{ "commits": [...] }`. No default:
    /// a missing field must fail so we don't silently yield [].
    #[serde(alias = "commitList")]
    pub(super) commits: Vec<OriginCommit>,
    #[serde(default)]
    pub(super) truncated: bool,
}

/// Parse an Origin list that arrives either wrapped (`W`, e.g.
/// `{ "comments": [...] }`) or as a bare array, which `wrap` lifts into `W`.
/// Every wrapper DTO leaves its list field without `#[serde(default)]`, so an
/// unexpected object — a renamed key, or `{"error": …}` on a zero exit — fails
/// both shapes and surfaces the bare-array parse error instead of `[]`.
pub(super) fn parse_list<W, T>(
    raw: &str,
    what: &str,
    wrap: impl FnOnce(Vec<T>) -> W,
) -> Result<W, GithubError>
where
    W: for<'de> Deserialize<'de>,
    T: for<'de> Deserialize<'de>,
{
    parse_json::<W>(raw, what).or_else(|_| parse_json::<Vec<T>>(raw, what).map(wrap))
}

pub(super) fn parse_json<T: for<'de> Deserialize<'de>>(
    raw: &str,
    what: &str,
) -> Result<T, GithubError> {
    serde_json::from_str(raw).map_err(|err| {
        GithubError::InvalidResponse(format!("Could not parse Origin {what}: {err}"))
    })
}
