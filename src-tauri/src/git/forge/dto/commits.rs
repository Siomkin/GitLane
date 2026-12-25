use serde::Deserialize;

use super::{GqlAuthor, GqlNodes};
use crate::git::types::PrCommit;

// ---- GraphQL commit-signature response shapes ----
//
// `gh pr view --json commits` caps the projection at GitHub's limit and carries
// no signature data, so the authoritative commit list (with per-commit
// verification) comes from this paginated GraphQL read (PullRequest.commits →
// commit → …). An unsigned commit serializes `signature: null`.

#[derive(Deserialize)]
pub(in crate::git::forge) struct GqlCommitsResp {
    pub(in crate::git::forge) data: GqlCommitsData,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GqlCommitsData {
    pub(in crate::git::forge) repository: GqlCommitsRepo,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GqlCommitsRepo {
    pub(in crate::git::forge) pull_request: GqlCommitsPr,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GqlCommitsPr {
    pub(in crate::git::forge) commits: GqlNodes<GqlCommitNode>,
}
#[derive(Deserialize)]
pub(in crate::git::forge) struct GqlCommitNode {
    pub(in crate::git::forge) commit: GqlSignedCommit,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GqlSignedCommit {
    pub(in crate::git::forge) oid: String,
    #[serde(default)]
    pub(in crate::git::forge) message_headline: String,
    #[serde(default)]
    pub(in crate::git::forge) authored_date: String,
    #[serde(default)]
    pub(in crate::git::forge) signature: Option<GqlSignature>,
    #[serde(default)]
    pub(in crate::git::forge) author: Option<GqlCommitAuthor>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GqlCommitAuthor {
    #[serde(default)]
    pub(in crate::git::forge) name: String,
    #[serde(default)]
    pub(in crate::git::forge) user: Option<GqlAuthor>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(in crate::git::forge) struct GqlSignature {
    #[serde(default)]
    pub(in crate::git::forge) is_valid: bool,
}

impl GqlCommitNode {
    pub(in crate::git::forge) fn into_commit(self) -> PrCommit {
        let c = self.commit;
        // Verified only when GitHub itself reports a valid signature.
        let verified = c.signature.map(|s| s.is_valid).unwrap_or(false);
        // Prefer the GitHub login; fall back to the display name, then empty.
        let author_login = c
            .author
            .as_ref()
            .and_then(|a| a.user.as_ref())
            .map(|u| u.login.clone())
            .unwrap_or_default();
        let author_name = c
            .author
            .map(|a| a.name)
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| author_login.clone());
        PrCommit {
            oid: c.oid,
            headline: c.message_headline,
            authored_date: c.authored_date,
            author_name,
            author_login,
            verified,
        }
    }
}
