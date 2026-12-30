//! CI checks for a Gitea / Forgejo pull request, read from the head commit's
//! combined status (the latest status per context, Actions jobs included).

use serde::Deserialize;

use crate::git::types::{CheckState, PrCheck};
use crate::num::u64_from_usize;

use super::super::domain::GithubError;
use super::super::rest::parse;
use super::dto::GiteaPullRequest;
use super::pagination::PAGE_SIZE;
use super::transport::GiteaApi;

const MAX_CHECK_PAGES: usize = 20;

#[derive(Debug, Deserialize)]
struct CombinedStatus {
    /// `null` on Gitea when the page holds no statuses.
    #[serde(default)]
    statuses: Option<Vec<CommitStatus>>,
}

#[derive(Debug, Deserialize)]
struct CommitStatus {
    #[serde(default)]
    context: String,
    #[serde(default)]
    status: String,
}

impl CommitStatus {
    fn into_check(self) -> PrCheck {
        let state = match self.status.as_str() {
            "success" => CheckState::Pass,
            "skipped" => CheckState::Skipped,
            "pending" | "running" | "" => CheckState::Pending,
            // `warning` included: Gitea's own combined state counts it as a failure.
            _ => CheckState::Fail,
        };
        PrCheck {
            name: self.context,
            state,
        }
    }
}

pub(super) fn pr_checks(
    api: &dyn GiteaApi,
    repo: &str,
    number: u64,
) -> Result<Vec<PrCheck>, GithubError> {
    let raw = api.get("pull request detail", &format!("{repo}/pulls/{number}"))?;
    let pr: GiteaPullRequest = parse(&raw, "pull request detail")?;
    let sha = pr
        .head
        .map(|head| head.sha)
        .filter(|sha| !sha.is_empty())
        .ok_or_else(|| {
            GithubError::CommandFailed(format!("Pull request #{number} has no head commit."))
        })?;

    let mut checks = Vec::new();
    for page in 1..=MAX_CHECK_PAGES {
        let resp = api.get_page(
            "pull request checks",
            &format!("{repo}/commits/{sha}/status?page={page}&limit={PAGE_SIZE}"),
        )?;
        let combined: CombinedStatus = parse(&resp.body, "pull request checks")?;
        let statuses = combined.statuses.unwrap_or_default();
        if statuses.is_empty() {
            break;
        }
        checks.extend(statuses.into_iter().map(CommitStatus::into_check));
        // The body's `total_count` is only this page's length on Gitea; the header is the real total.
        if resp
            .total_count
            .is_some_and(|total| u64_from_usize(checks.len()) >= total)
        {
            break;
        }
    }
    Ok(checks)
}

#[cfg(test)]
mod tests {
    use super::super::transport::RestClient;
    use super::*;
    use crate::git::oauth::http::testing::MockTransport;

    const PR: &str = r#"{"number":7,"head":{"ref":"feat","sha":"abc123"}}"#;

    fn client(http: &MockTransport) -> RestClient<'_> {
        RestClient::new(
            http,
            "Gitea",
            "https://git.example.com",
            "git.example.com",
            "tok",
        )
    }

    #[test]
    fn reads_every_page_of_the_head_commits_statuses() {
        let total = &[("X-Total-Count", "7")];
        let http = MockTransport::new(vec![
            MockTransport::ok(200, PR),
            MockTransport::ok_with_headers(
                200,
                r#"{"state":"failure","total_count":4,"statuses":[
                    {"context":"CI / test (pull_request)","status":"success"},
                    {"context":"b","status":"skipped"},
                    {"context":"c","status":"pending"},
                    {"context":"d","status":"running"}]}"#,
                total,
            ),
            MockTransport::ok_with_headers(
                200,
                r#"{"state":"failure","total_count":3,"statuses":[
                    {"context":"e","status":"failure"},
                    {"context":"f","status":"error"},
                    {"context":"g","status":"warning"}]}"#,
                total,
            ),
        ]);

        let checks = pr_checks(&client(&http), "repos/alice/acme", 7).unwrap();

        assert_eq!(checks[0].name, "CI / test (pull_request)");
        assert_eq!(
            checks.iter().map(|c| c.state).collect::<Vec<_>>(),
            [
                CheckState::Pass,
                CheckState::Skipped,
                CheckState::Pending,
                CheckState::Pending,
                CheckState::Fail,
                CheckState::Fail,
                CheckState::Fail,
            ]
        );
        let requests = http.requests.lock().unwrap();
        assert_eq!(requests.len(), 3);
        assert_eq!(
            requests[1].url,
            "https://git.example.com/api/v1/repos/alice/acme/commits/abc123/status?page=1&limit=50"
        );
    }

    #[test]
    fn a_commit_without_statuses_has_no_checks() {
        let http = MockTransport::new(vec![
            MockTransport::ok(200, PR),
            MockTransport::ok(200, r#"{"state":"pending","statuses":null}"#),
        ]);
        assert!(
            pr_checks(&client(&http), "repos/alice/acme", 7)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn a_refused_status_read_is_an_error_not_an_empty_list() {
        let http = MockTransport::new(vec![
            MockTransport::ok(200, PR),
            MockTransport::ok(403, r#"{"message":"forbidden"}"#),
        ]);
        assert!(matches!(
            pr_checks(&client(&http), "repos/alice/acme", 7),
            Err(GithubError::NotAuthenticated { .. })
        ));
    }
}
