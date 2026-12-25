use crate::git::forge::domain::{GithubContext, GithubError};
use crate::git::types::PrCheck;

use super::super::dto::{OriginCheck, parse_json};
use super::{repo_slug, run};

fn checks_args(repo: &str, number: u64) -> Vec<String> {
    vec![
        "pr".into(),
        "checks".into(),
        number.to_string(),
        "--json".into(),
        "name,status,conclusion,group".into(),
        "-R".into(),
        repo.into(),
    ]
}

pub(in crate::git::forge::origin) fn pr_checks(
    ctx: &GithubContext,
    number: u64,
) -> Result<Vec<PrCheck>, GithubError> {
    let repo = repo_slug(&ctx.repository);
    let raw = run(ctx, &checks_args(&repo, number))?;
    parse_checks(&raw)
}

fn parse_checks(raw: &str) -> Result<Vec<PrCheck>, GithubError> {
    let checks: Vec<OriginCheck> = parse_json(raw, "pull request checks")?;
    Ok(checks.into_iter().map(OriginCheck::into_check).collect())
}
