//! PR write operations over `gh pr` verbs, plus the reviewer picker source.

use super::super::bounded_output::CliError;
use super::super::cli::{repo_selector, rest_repo_path, run_gh};
use super::super::domain::GithubRepository;
use super::super::dto::GhCollaborator;
use super::{gh_api_args, target_repository};
use crate::git::forge::DraftState;
use crate::git::types::{PrCreateInput, PrReviewerCandidate, PrStateAction};

/// Submit a bodyless approval.
pub fn approve_pr(
    workdir: &str,
    repository: &GithubRepository,
    number: u64,
    token: Option<&str>,
) -> Result<String, CliError> {
    let num = number.to_string();
    let repo = repo_selector(repository);
    let args = approve_pr_args(&repo, &num);
    run_gh(workdir, &args, token)
}

fn approve_pr_args<'a>(repository: &'a str, num: &'a str) -> Vec<&'a str> {
    target_repository(vec!["pr", "review", num, "--approve"], repository)
}

/// Change a PR's lifecycle state: close, reopen, or mark a draft ready for review.
pub fn set_pr_state(
    workdir: &str,
    repository: &GithubRepository,
    number: u64,
    action: PrStateAction,
    token: Option<&str>,
) -> Result<String, CliError> {
    let num = number.to_string();
    let repo = repo_selector(repository);
    let args = set_pr_state_args(&repo, &num, action);
    run_gh(workdir, &args, token)
}

/// Pure argument builder for [`set_pr_state`].
fn set_pr_state_args<'a>(repository: &'a str, num: &'a str, action: PrStateAction) -> Vec<&'a str> {
    let sub = match action {
        PrStateAction::Close => "close",
        PrStateAction::Reopen => "reopen",
        PrStateAction::Ready => "ready",
    };
    target_repository(vec!["pr", sub, num], repository)
}

/// Open a new PR from `head` into `base`. Returns gh's output (the new PR URL).
pub fn create_pr(
    workdir: &str,
    repository: &GithubRepository,
    input: &PrCreateInput,
    token: Option<&str>,
) -> Result<String, CliError> {
    if input.title.trim().is_empty() {
        return Err("A title is required to open a pull request."
            .to_string()
            .into());
    }
    let repo = repo_selector(repository);
    let args = create_pr_args(&repo, input);
    run_gh(workdir, &args, token)
}

/// Pure argument builder for [`create_pr`].
///
/// `--reviewer` is repeated per login, which is how `gh` takes more than one.
fn create_pr_args<'a>(repository: &'a str, input: &'a PrCreateInput) -> Vec<&'a str> {
    let mut args = vec![
        "pr",
        "create",
        "--base",
        &input.base,
        "--head",
        &input.head,
        "--title",
        &input.title,
        "--body",
        &input.body,
    ];
    match DraftState::from_draft(input.draft) {
        DraftState::Draft => args.push("--draft"),
        DraftState::Ready => {}
    }
    for reviewer in &input.reviewers {
        args.push("--reviewer");
        args.push(reviewer);
    }
    target_repository(args, repository)
}

/// Repository collaborators, as review-request candidates.
///
/// `gh api` rather than `gh pr`: there is no `gh pr reviewers` subcommand, and
/// the collaborators endpoint is the same list GitHub's own reviewer picker
/// offers. A caller without push access gets a 403, which surfaces as "no
/// candidates" rather than an error — the reviewer row is optional, and failing
/// the whole dialog over it would be worse than hiding a picker.
pub fn reviewer_candidates(
    workdir: &str,
    repository: &GithubRepository,
    token: Option<&str>,
) -> Result<Vec<PrReviewerCandidate>, CliError> {
    let path = reviewer_candidates_path(repository);
    let args = gh_api_args(&repository.host, &path);
    let Ok(raw) = run_gh(workdir, &args, token) else {
        return Ok(Vec::new());
    };
    let parsed: Vec<GhCollaborator> = serde_json::from_str(&raw).unwrap_or_default();
    Ok(parsed
        .into_iter()
        .map(|user| PrReviewerCandidate {
            name: user.name.clone().unwrap_or_else(|| user.login.clone()),
            login: user.login,
            avatar_url: user.avatar_url,
        })
        .collect())
}

fn reviewer_candidates_path(repository: &GithubRepository) -> String {
    format!("{}/collaborators?per_page=100", rest_repo_path(repository))
}
