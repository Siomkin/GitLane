//! Transport for the shared Gitea / Forgejo REST API v1 pull-request adapter.
//!
//! Uses [`rest::RestClient`] over [`HttpTransport`] with `Authorization: token
//! <token>` and the repository's resolved `{web_root}/api/v1` base URL (keeping
//! scheme, explicit port, and optional reverse-proxy subpath).

use serde::Deserialize;

use crate::git::oauth::http::HttpTransport;

use super::super::domain::GithubError;
use super::super::rest;
use super::pagination::{GiteaPage, page_from_response};

pub(super) const DIFF_RESPONSE_LIMIT: usize = super::super::bounded_output::DIFF_STDOUT_LIMIT;

/// Gitea / Forgejo REST API v1 transport (`path` is relative to `{web_root}/api/v1`).
pub trait GiteaApi {
    fn get(&self, operation: &'static str, path: &str) -> Result<String, GithubError>;
    fn get_page(&self, operation: &'static str, path: &str) -> Result<GiteaPage, GithubError>;
    fn get_text(&self, operation: &'static str, path: &str) -> Result<String, GithubError>;
    fn post_json(
        &self,
        operation: &'static str,
        path: &str,
        body: &str,
    ) -> Result<String, GithubError>;
    fn patch_json(
        &self,
        operation: &'static str,
        path: &str,
        body: &str,
    ) -> Result<String, GithubError>;
}

/// Direct Gitea / Forgejo REST API v1 client over the shared [`rest::RestClient`].
pub struct RestClient<'a> {
    rest: rest::RestClient<'a>,
}

impl<'a> RestClient<'a> {
    pub fn new(
        http: &'a dyn HttpTransport,
        provider_label: &'static str,
        web_root: &str,
        host: &str,
        token: &str,
    ) -> Self {
        let trimmed_root = web_root.trim_end_matches('/');
        let map_error = if provider_label == "Forgejo" {
            map_forgejo_http_error
        } else {
            map_gitea_http_error
        };
        Self {
            rest: rest::RestClient::new(
                http,
                rest::RestConfig {
                    provider: provider_label,
                    base_url: format!("{trimmed_root}/api/v1"),
                    host,
                    auth: format!("token {token}"),
                    token,
                    extra_secrets: &[],
                    map_error,
                },
            ),
        }
    }
}

impl GiteaApi for RestClient<'_> {
    fn get(&self, operation: &'static str, path: &str) -> Result<String, GithubError> {
        self.rest.get_json(operation, path)
    }

    fn get_page(&self, operation: &'static str, path: &str) -> Result<GiteaPage, GithubError> {
        let resp = self.rest.get_json_response(operation, path)?;
        Ok(page_from_response(resp))
    }

    fn get_text(&self, operation: &'static str, path: &str) -> Result<String, GithubError> {
        self.rest.get_text(operation, path, DIFF_RESPONSE_LIMIT)
    }

    fn post_json(
        &self,
        operation: &'static str,
        path: &str,
        body: &str,
    ) -> Result<String, GithubError> {
        self.rest.post_json(operation, path, body)
    }

    fn patch_json(
        &self,
        operation: &'static str,
        path: &str,
        body: &str,
    ) -> Result<String, GithubError> {
        self.rest.patch_json(operation, path, body)
    }
}

fn map_gitea_http_error(
    operation: &'static str,
    host: &str,
    status: u16,
    body: &str,
) -> GithubError {
    map_http_error("Gitea", operation, host, status, body)
}

fn map_forgejo_http_error(
    operation: &'static str,
    host: &str,
    status: u16,
    body: &str,
) -> GithubError {
    map_http_error("Forgejo", operation, host, status, body)
}

fn map_http_error(
    forge: &'static str,
    operation: &'static str,
    host: &str,
    status: u16,
    body: &str,
) -> GithubError {
    let detail = gitea_message(body);
    match status {
        401 => super::token_rejected(forge, host),
        // Gitea/Forgejo returns HTTP 403 for both insufficient token scopes
        // (sometimes without the literal word "scope") and missing repository
        // permissions. Surface `NotAuthenticated` so token recovery stays
        // available while keeping permission-denied wording clear.
        403 => match detail {
            Some(msg)
                if msg.to_ascii_lowercase().contains("scope")
                    || msg.to_ascii_lowercase().contains("token") =>
            {
                GithubError::NotAuthenticated {
                    host: host.to_string(),
                    account: None,
                    hint: Some(format!(
                        "{msg} Update your {forge} access token in Settings → Accounts with repository and issue read/write scopes."
                    )),
                }
            }
            Some(msg) => GithubError::NotAuthenticated {
                host: host.to_string(),
                account: None,
                hint: Some(format!(
                    "{msg} Your {forge} account or saved keychain token for {host} lacks permission to {operation}. Check your repository permissions or update the token in Settings → Accounts with repository and issue read/write scopes."
                )),
            },
            None => GithubError::NotAuthenticated {
                host: host.to_string(),
                account: None,
                hint: Some(format!(
                    "Permission denied to {operation} on {host}. Check your repository permissions or update your {forge} access token in Settings → Accounts with repository and issue read/write scopes."
                )),
            },
        },
        404 => GithubError::CommandFailed(
            detail.unwrap_or_else(|| format!("{forge} returned 404 for {operation}.")),
        ),
        429 => GithubError::RateLimited { reset_at: None },
        _ => GithubError::CommandFailed(
            detail.unwrap_or_else(|| format!("{forge} request failed ({status}) for {operation}.")),
        ),
    }
}

fn gitea_message(body: &str) -> Option<String> {
    #[derive(Deserialize)]
    struct GiteaErrorBody {
        #[serde(default)]
        message: Option<String>,
    }
    let parsed: GiteaErrorBody = serde_json::from_str(body).ok()?;
    parsed
        .message
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::oauth::http::HttpError;
    use crate::git::oauth::http::testing::MockTransport;

    #[test]
    fn builds_api_v1_url_with_custom_port_subpath_and_token_header() {
        let http = MockTransport::new(vec![MockTransport::ok(200, "[]")]);
        let client = RestClient::new(
            &http,
            "Gitea",
            "https://git.example.com:3000/git/",
            "git.example.com:3000",
            "gitea-secret-token",
        );
        let body = client
            .get("list pull requests", "repos/alice/acme/pulls?state=all")
            .unwrap();
        assert_eq!(body, "[]");

        let reqs = http.requests.lock().unwrap();
        assert_eq!(reqs.len(), 1);
        assert_eq!(
            reqs[0].url,
            "https://git.example.com:3000/git/api/v1/repos/alice/acme/pulls?state=all"
        );
        assert!(
            reqs[0]
                .headers
                .iter()
                .any(|(k, v)| k == "Authorization" && v == "token gitea-secret-token")
        );
    }

    #[test]
    fn maps_401_distinctly_and_redacts_secret_from_errors() {
        let secret = "gt-super-secret-value-99";
        let http = MockTransport::new(vec![
            MockTransport::ok(401, r#"{"message":"token is required"}"#),
            MockTransport::ok(
                403,
                &format!(r#"{{"message":"missing scope for {secret}"}}"#),
            ),
            MockTransport::ok(403, r#"{"message":"user should have permission to write"}"#),
            MockTransport::ok(403, ""),
            Err(HttpError::Transport(format!(
                "failed sending Authorization: token {secret}"
            ))),
        ]);
        let client = RestClient::new(
            &http,
            "Gitea",
            "http://git.lan:3000",
            "git.lan:3000",
            secret,
        );

        let err401 = client
            .get("list pull requests", "repos/a/b/pulls")
            .unwrap_err();
        let msg401 = err401.to_ipc_string();
        assert!(msg401.contains("rejected"), "{msg401}");
        assert!(msg401.contains("git.lan:3000"), "{msg401}");
        assert!(!msg401.contains("No Gitea"), "{msg401}");

        let err403_scope = client
            .get("list pull requests", "repos/a/b/pulls")
            .unwrap_err();
        assert!(matches!(err403_scope, GithubError::NotAuthenticated { .. }));
        let msg403_scope = err403_scope.to_ipc_string();
        assert!(
            !msg403_scope.contains(secret),
            "secret leaked: {msg403_scope}"
        );
        assert!(
            msg403_scope.contains("Settings → Accounts"),
            "{msg403_scope}"
        );

        // Non-"scope" 403 responses preserve permission-denied wording AND keep token recovery.
        let err403_perm = client
            .get("merge pull request", "repos/a/b/pulls/1/merge")
            .unwrap_err();
        assert!(matches!(err403_perm, GithubError::NotAuthenticated { .. }));
        let msg403_perm = err403_perm.to_ipc_string();
        assert!(
            msg403_perm.contains("user should have permission to write"),
            "{msg403_perm}"
        );
        assert!(msg403_perm.contains("lacks permission"), "{msg403_perm}");
        assert!(msg403_perm.contains("Settings → Accounts"), "{msg403_perm}");

        let err403_empty = client
            .get("list pull requests", "repos/a/b/pulls")
            .unwrap_err();
        assert!(matches!(err403_empty, GithubError::NotAuthenticated { .. }));
        let msg403_empty = err403_empty.to_ipc_string();
        assert!(msg403_empty.contains("Permission denied"), "{msg403_empty}");
        assert!(
            msg403_empty.contains("Settings → Accounts"),
            "{msg403_empty}"
        );

        let net_err = client
            .get("list pull requests", "repos/a/b/pulls")
            .unwrap_err();
        let msg_net = net_err.to_ipc_string();
        assert!(!msg_net.contains(secret), "secret leaked: {msg_net}");
    }

    #[test]
    fn patch_json_uses_patch_method() {
        let http = MockTransport::new(vec![MockTransport::ok(200, r#"{"state":"closed"}"#)]);
        let client = RestClient::new(
            &http,
            "Forgejo",
            "https://code.example.com:8443",
            "code.example.com:8443",
            "tok",
        );
        client
            .patch_json(
                "close pull request",
                "repos/a/b/pulls/7",
                r#"{"state":"closed"}"#,
            )
            .unwrap();
        let reqs = http.requests.lock().unwrap();
        assert_eq!(reqs[0].method, "PATCH");
        assert_eq!(
            reqs[0].url,
            "https://code.example.com:8443/api/v1/repos/a/b/pulls/7"
        );
    }
}
