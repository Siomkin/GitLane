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
