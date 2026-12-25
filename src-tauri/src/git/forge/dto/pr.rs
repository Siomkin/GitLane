//! `gh pr list` / `gh pr view` projection shapes and their conversions.

use serde::Deserialize;

use crate::git::types::{CheckState, PrAuthor, PrComment, PrCommit};

#[derive(Deserialize, Default)]
pub(in crate::git::forge) struct GhAuthor {
    #[serde(default)]
    pub(in crate::git::forge) login: String,
    #[serde(default)]
    pub(in crate::git::forge) name: Option<String>,
}

impl GhAuthor {
    pub(in crate::git::forge) fn into_author(self) -> PrAuthor {
        PrAuthor {
            login: self.login,
            name: self.name.unwrap_or_default(),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GhPrSummary {
    pub(in crate::git::forge) number: u64,
    pub(in crate::git::forge) title: String,
    pub(in crate::git::forge) state: String,
    pub(in crate::git::forge) head_ref_name: String,
    pub(in crate::git::forge) base_ref_name: String,
    pub(in crate::git::forge) author: GhAuthor,
    pub(in crate::git::forge) created_at: String,
    pub(in crate::git::forge) additions: u64,
    pub(in crate::git::forge) deletions: u64,
    pub(in crate::git::forge) changed_files: u64,
    pub(in crate::git::forge) is_draft: bool,
    pub(in crate::git::forge) url: String,
    #[serde(default)]
    pub(in crate::git::forge) mergeable: String,
}

#[derive(Deserialize)]
pub(in crate::git::forge) struct GhFile {
    pub(in crate::git::forge) path: String,
}

/// Author shape inside the `comments` projection — only `login` is populated.
#[derive(Deserialize, Default)]
pub(in crate::git::forge) struct GhCommentAuthor {
    #[serde(default)]
    pub(in crate::git::forge) login: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GhComment {
    #[serde(default)]
    pub(in crate::git::forge) author: GhCommentAuthor,
    #[serde(default)]
    pub(in crate::git::forge) body: String,
    #[serde(default)]
    pub(in crate::git::forge) created_at: String,
}

impl GhComment {
    pub(in crate::git::forge) fn into_comment(self) -> PrComment {
        let login = self.author.login;
        PrComment {
            author: PrAuthor {
                name: login.clone(),
                login,
            },
            body: self.body,
            created_at: self.created_at,
        }
    }
}

/// A requested reviewer — a `User` (login) or a `Team` (name/slug). gh tags the
/// union with `__typename`; we just want a display handle.
#[derive(Deserialize)]
pub(in crate::git::forge) struct GhReviewer {
    #[serde(default)]
    pub(in crate::git::forge) login: String,
    #[serde(default)]
    pub(in crate::git::forge) name: Option<String>,
    #[serde(default)]
    pub(in crate::git::forge) slug: Option<String>,
}

impl GhReviewer {
    pub(in crate::git::forge) fn into_author(self) -> PrAuthor {
        let handle = if !self.login.is_empty() {
            self.login
        } else {
            self.name.or(self.slug).unwrap_or_default()
        };
        PrAuthor {
            name: handle.clone(),
            login: handle,
        }
    }
}

#[derive(Deserialize)]
pub(in crate::git::forge) struct GhLabel {
    #[serde(default)]
    pub(in crate::git::forge) name: String,
    #[serde(default)]
    pub(in crate::git::forge) color: String,
}

#[derive(Deserialize)]
pub(in crate::git::forge) struct GhMilestone {
    #[serde(default)]
    pub(in crate::git::forge) title: String,
}

/// One author entry inside a commit's `authors` array. GitHub can return an
/// empty array (no resolvable author), which we map to a missing-author commit.
#[derive(Deserialize, Default)]
pub(in crate::git::forge) struct GhCommitAuthor {
    #[serde(default)]
    pub(in crate::git::forge) login: String,
    #[serde(default)]
    pub(in crate::git::forge) name: String,
}

/// A commit in the `commits` projection of `gh pr view`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GhCommit {
    pub(in crate::git::forge) oid: String,
    #[serde(default)]
    pub(in crate::git::forge) message_headline: String,
    #[serde(default)]
    pub(in crate::git::forge) authored_date: String,
    #[serde(default)]
    pub(in crate::git::forge) authors: Vec<GhCommitAuthor>,
}

impl GhCommit {
    pub(in crate::git::forge) fn into_commit(self) -> PrCommit {
        // GitHub may list several authors (co-authored) or none; show the first,
        // preferring display name over login, and leave both empty when absent.
        let (author_name, author_login) = match self.authors.into_iter().next() {
            Some(a) => {
                let name = if a.name.is_empty() {
                    a.login.clone()
                } else {
                    a.name
                };
                (name, a.login)
            }
            None => (String::new(), String::new()),
        };
        PrCommit {
            oid: self.oid,
            headline: self.message_headline,
            authored_date: self.authored_date,
            author_name,
            author_login,
            // `gh pr view` carries no signature data; the paginated GraphQL
            // commit read fills real verification in when the Commits tab opens.
            verified: false,
        }
    }
}

#[derive(Deserialize)]
pub(in crate::git::forge) struct GhReview {
    #[serde(default)]
    pub(in crate::git::forge) author: GhAuthor,
    #[serde(default)]
    pub(in crate::git::forge) state: String,
}

#[derive(Deserialize)]
pub(in crate::git::forge) struct GhCheck {
    #[serde(default)]
    pub(in crate::git::forge) name: Option<String>,
    #[serde(default)]
    pub(in crate::git::forge) context: Option<String>,
    #[serde(default)]
    pub(in crate::git::forge) conclusion: Option<String>,
    #[serde(default)]
    pub(in crate::git::forge) state: Option<String>,
}

impl GhCheck {
    pub(in crate::git::forge) fn name(&self) -> String {
        self.name
            .clone()
            .or_else(|| self.context.clone())
            .unwrap_or_else(|| "check".to_string())
    }

    /// Display check result. A SUCCESS conclusion (or SUCCESS state) passes;
    /// NEUTRAL/SKIPPED stay distinct; a present non-success conclusion (or
    /// FAILURE/ERROR state) fails; anything still in flight (no conclusion and
    /// a pending/absent state) is pending rather than collapsed into a failure.
    pub(in crate::git::forge) fn status(&self) -> CheckState {
        if let Some(c) = &self.conclusion {
            return match c.as_str() {
                "SUCCESS" => CheckState::Pass,
                "NEUTRAL" | "SKIPPED" => CheckState::Skipped,
                "" => CheckState::Pending,
                _ => CheckState::Fail,
            };
        }
        match self.state.as_deref() {
            Some("SUCCESS") => CheckState::Pass,
            Some("FAILURE") | Some("ERROR") => CheckState::Fail,
            _ => CheckState::Pending,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GhPrDetail {
    pub(in crate::git::forge) number: u64,
    pub(in crate::git::forge) title: String,
    pub(in crate::git::forge) state: String,
    pub(in crate::git::forge) head_ref_name: String,
    pub(in crate::git::forge) base_ref_name: String,
    pub(in crate::git::forge) author: GhAuthor,
    pub(in crate::git::forge) created_at: String,
    pub(in crate::git::forge) additions: u64,
    pub(in crate::git::forge) deletions: u64,
    pub(in crate::git::forge) changed_files: u64,
    pub(in crate::git::forge) is_draft: bool,
    pub(in crate::git::forge) url: String,
    #[serde(default)]
    pub(in crate::git::forge) body: String,
    #[serde(default)]
    pub(in crate::git::forge) comments: Vec<GhComment>,
    #[serde(default)]
    pub(in crate::git::forge) files: Vec<GhFile>,
    #[serde(default)]
    pub(in crate::git::forge) mergeable: String,
    #[serde(default)]
    pub(in crate::git::forge) review_requests: Vec<GhReviewer>,
    #[serde(default)]
    pub(in crate::git::forge) reviews: Vec<GhReview>,
    #[serde(default)]
    pub(in crate::git::forge) assignees: Vec<GhAuthor>,
    #[serde(default)]
    pub(in crate::git::forge) labels: Vec<GhLabel>,
    #[serde(default)]
    pub(in crate::git::forge) milestone: Option<GhMilestone>,
    #[serde(default)]
    pub(in crate::git::forge) commits: Vec<GhCommit>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GhChecksOnly {
    #[serde(default)]
    pub(in crate::git::forge) status_check_rollup: Vec<GhCheck>,
}
