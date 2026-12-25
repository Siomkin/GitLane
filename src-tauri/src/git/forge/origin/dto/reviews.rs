use serde::Deserialize;

use crate::git::types::{PrAuthor, PrReview, ReviewState};

use super::OriginActor;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge::origin) struct OriginReview {
    #[serde(default)]
    author: Option<OriginActor>,
    #[serde(default)]
    author_id: String,
    #[serde(default, alias = "state", alias = "status")]
    verdict: String,
    #[serde(default)]
    dismissal: Option<OriginReviewDismissal>,
}

#[derive(Debug, Deserialize)]
struct OriginReviewDismissal {}

impl OriginReview {
    pub(in crate::git::forge::origin) fn into_review(self) -> PrReview {
        let author = self
            .author
            .map(OriginActor::into_author)
            .unwrap_or_else(|| PrAuthor {
                login: self.author_id.clone(),
                name: self.author_id,
            });
        let state = if self.dismissal.is_some() {
            ReviewState::Dismissed
        } else {
            match self.verdict.to_ascii_lowercase().as_str() {
                "approve" | "approved" => ReviewState::Approved,
                "request_changes" | "request-changes" | "changes_requested" => {
                    ReviewState::ChangesRequested
                }
                "comment" | "commented" => ReviewState::Commented,
                "dismissed" => ReviewState::Dismissed,
                _ => ReviewState::Other(self.verdict),
            }
        };
        PrReview { author, state }
    }
}

#[derive(Debug, Deserialize)]
pub(in crate::git::forge::origin) struct OriginReviewList {
    pub(in crate::git::forge::origin) reviews: Vec<OriginReview>,
}
