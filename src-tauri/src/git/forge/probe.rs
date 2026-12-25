//! On-demand, unauthenticated forge detection probe for self-hosted servers.
//!
//! Never called on repository open (`repo_forge` / `summary()` stays pure
//! offline `libgit2`). Invoked only when the user explicitly clicks **Detect**
//! in Repository → Remotes.

use std::time::Duration;

use serde::Deserialize;

use crate::git::oauth::http::{HttpError, HttpTransport, UreqTransport};
use crate::git::types::ForgeProbeResult;

use super::ForgeKind;
use super::resolution::web_url::parse_web_url_override;

/// Short timeout for interactive Detect clicks so an unreachable LAN host fails
/// fast without hanging the Remotes edit form.
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);

/// Cap probe responses to 16 KiB — `/api/v1/version` is a tiny JSON object.
const PROBE_RESPONSE_LIMIT: usize = 16 * 1024;

/// Probe `web_url` with an unauthenticated `GET {web_url}/api/v1/version`
/// request to detect a self-hosted Gitea or Forgejo server.
///
/// # Errors
/// Returns an error if `web_url` is not a valid HTTP(S) base URL or if the
/// server could not be contacted.
pub fn probe_remote_forge(web_url: &str) -> Result<ForgeProbeResult, String> {
    // Disallow cross-origin redirects so an arbitrary host cannot redirect the
    // probe to another Gitea instance (or loopback) and claim its identity.
    let http = UreqTransport::for_probe(PROBE_TIMEOUT);
    probe_with(&http, web_url)
}

pub(crate) fn probe_with(
    http: &dyn HttpTransport,
    web_url: &str,
) -> Result<ForgeProbeResult, String> {
    let normalized = parse_web_url_override(web_url)?;
    let endpoint = format!("{}/api/v1/version", normalized.as_str());
    let headers = [("Accept", "application/json")];

    let response = match http.get_with_limit(&endpoint, &headers, PROBE_RESPONSE_LIMIT) {
        Ok(resp) => resp,
        // A large HTML 404/login page exceeds the 16 KiB probe cap; treat it as
        // an unrecognized response rather than an unreachable host error.
        Err(HttpError::ResponseTooLarge { .. }) => {
            return Ok(ForgeProbeResult {
                kind: None,
                version: None,
                web_url: normalized.as_str().to_string(),
            });
        }
        Err(err) => return Err(format!("Could not reach {}: {err}", normalized.as_str())),
    };

    if !response.is_success() {
        return Ok(ForgeProbeResult {
            kind: None,
            version: None,
            web_url: normalized.as_str().to_string(),
        });
    }

    let Some(version) = parse_gitea_version(&response.body) else {
        return Ok(ForgeProbeResult {
            kind: None,
            version: None,
            web_url: normalized.as_str().to_string(),
        });
    };

    let kind = classify_version_string(&version);
    Ok(ForgeProbeResult {
        kind: Some(kind.key().to_string()),
        version: Some(version),
        web_url: normalized.as_str().to_string(),
    })
}

fn parse_gitea_version(body: &str) -> Option<String> {
    // Gitea and Forgejo `ServerVersion` returns exclusively `{"version":"..."}`.
    // Reject extra fields so unrelated APIs serving `{"version":...,"build":...}`
    // at `/api/v1/version` are not misclassified as Gitea.
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct VersionPayload {
        version: Option<String>,
    }
    let parsed: VersionPayload = serde_json::from_str(body).ok()?;
    let version = parsed.version?.trim().to_string();
    if version.is_empty() || version.len() > 128 || version.chars().any(char::is_control) {
        return None;
    }
    Some(version)
}

fn classify_version_string(version: &str) -> ForgeKind {
    let lower = version.to_ascii_lowercase();
    if lower.contains("forgejo") || lower.contains("+gitea-") {
        ForgeKind::Forgejo
    } else {
        ForgeKind::Gitea
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::oauth::http::HttpError;
    use crate::git::oauth::http::testing::MockTransport;

    #[test]
    fn detects_gitea_and_preserves_custom_port_and_subpath_without_credentials() {
        let http = MockTransport::new(vec![MockTransport::ok(200, r#"{"version":"1.23.4"}"#)]);
        let res = probe_with(&http, "https://git.example.com:3000/git/").unwrap();
        assert_eq!(res.kind.as_deref(), Some("gitea"));
        assert_eq!(res.version.as_deref(), Some("1.23.4"));
        assert_eq!(res.web_url, "https://git.example.com:3000/git");

        let reqs = http.requests.lock().unwrap();
        assert_eq!(reqs.len(), 1);
        assert_eq!(
            reqs[0].url,
            "https://git.example.com:3000/git/api/v1/version"
        );
        assert!(
            reqs[0]
                .headers
                .iter()
                .all(|(k, _)| !k.eq_ignore_ascii_case("authorization")),
            "probe must stay unauthenticated"
        );
        assert_eq!(reqs[0].max_bytes, PROBE_RESPONSE_LIMIT);
    }

    #[test]
    fn detects_forgejo_from_version_marker() {
        let http = MockTransport::new(vec![MockTransport::ok(
            200,
            r#"{"version":"9.0.3+gitea-1.22.0"}"#,
        )]);
        let res = probe_with(&http, "https://code.example.com:8443").unwrap();
        assert_eq!(res.kind.as_deref(), Some("forgejo"));
        assert_eq!(res.version.as_deref(), Some("9.0.3+gitea-1.22.0"));
    }

    #[test]
    fn non_2xx_non_json_oversized_and_extra_field_payloads_return_none_gracefully() {
        let http = MockTransport::new(vec![
            MockTransport::ok(404, "not found"),
            MockTransport::ok(200, "<html>login</html>"),
            Err(HttpError::ResponseTooLarge {
                limit: PROBE_RESPONSE_LIMIT,
            }),
            MockTransport::ok(200, r#"{"version":"2.1.0","build":"abc"}"#),
            MockTransport::ok(200, "{\"version\":\"1.23.4\\ninjected\"}"),
        ]);
        for _ in 0..5 {
            let res = probe_with(&http, "https://git.example.com:3000").unwrap();
            assert_eq!(res.kind, None, "unexpected kind: {res:?}");
            assert_eq!(res.version, None, "unexpected version: {res:?}");
        }
    }

    #[test]
    fn rejects_invalid_url_and_surfaces_transport_errors() {
        let http = MockTransport::new(vec![Err(HttpError::Transport("timed out".into()))]);
        assert!(probe_with(&http, "ssh://git.example.com:2222").is_err());
        assert_eq!(http.request_count(), 0);
        assert!(probe_with(&http, "https://git.example.com:3000").is_err());
    }
}
