use crate::git::forge::domain::{GithubContext, GithubError};
use crate::git::types::PrReview;

use super::super::dto::{OriginReview, OriginReviewList, parse_list};
use super::{repo_slug, run};

fn view_reviews_args(repo: &str, number: u64) -> Vec<String> {
    vec![
        "pr".into(),
        "view".into(),
        number.to_string(),
        "--json".into(),
        "reviews".into(),
        "-R".into(),
        repo.into(),
    ]
}

pub(super) fn load_reviews(ctx: &GithubContext, number: u64) -> Result<Vec<PrReview>, GithubError> {
    let repo = repo_slug(&ctx.repository);
    let raw = run(ctx, &view_reviews_args(&repo, number))?;
    parse_reviews(&raw)
}

fn parse_reviews(raw: &str) -> Result<Vec<PrReview>, GithubError> {
    let list = parse_list(raw, "pull request reviews", |reviews| OriginReviewList {
        reviews,
    })?;
    Ok(list
        .reviews
        .into_iter()
        .map(OriginReview::into_review)
        .collect())
}
