//! Redirect origin matching and relative `Location` resolution for
//! [`super::ureq_client::UreqTransport`].
//!
//! `ureq`'s built-in `RedirectAuthHeaders::SameHost` compares only the hostname
//! and ignores ports (and automatically downgrades `POST`/`PATCH` on 301/302/303
//! into `GET`). Handling redirects here enforces exact `(scheme, host, port)`
//! origin checks before retaining `Authorization`, blocks cross-origin redirects
//! during unauthenticated forge probes, and prevents silent write-to-GET
//! downgrades.

use ureq::http::Uri;

use super::types::HttpError;

/// Maximum redirect hops followed for a single `GET` request.
pub(super) const MAX_REDIRECTS: usize = 10;

/// How [`super::ureq_client::UreqTransport`] handles `3xx` responses.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum RedirectPolicy {
    /// Follow `GET` redirects up to [`MAX_REDIRECTS`], keeping `Authorization`
    /// only when `(scheme, host, effective_port)` match the original origin.
    /// Non-`GET` writes fail loudly instead of silently turning into `GET`.
    GetSameOriginAuth,
    /// Follow `GET` redirects only while staying on the exact initial origin;
    /// stop on any cross-origin redirect and return the `3xx` response.
    SameOriginOnly,
}

/// Normalized HTTP(S) origin (`scheme`, lowercase `host`, effective `port`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct HttpOrigin {
    scheme: String,
    host: String,
    port: u16,
}

impl HttpOrigin {
    pub(super) fn parse(url: &str) -> Result<Self, HttpError> {
        let uri: Uri = url
            .parse()
            .map_err(|err| HttpError::Transport(format!("invalid request URL: {err}")))?;
        Self::from_uri(&uri)
    }

    fn from_uri(uri: &Uri) -> Result<Self, HttpError> {
        let scheme = uri
            .scheme_str()
            .map(str::to_ascii_lowercase)
            .filter(|s| s == "http" || s == "https")
            .ok_or_else(|| {
                HttpError::Transport(
                    "unsupported redirect URL scheme (expected http or https)".into(),
                )
            })?;
        let host = uri
            .host()
            .map(str::to_ascii_lowercase)
            .filter(|h| !h.is_empty())
            .ok_or_else(|| HttpError::Transport("redirect URL is missing a host".into()))?;
        let default_port = if scheme == "http" { 80 } else { 443 };
        let port = uri.port_u16().unwrap_or(default_port);
        Ok(Self { scheme, host, port })
    }
}

pub(super) fn is_redirect_status(status: u16) -> bool {
    matches!(status, 301 | 302 | 303 | 307 | 308)
}

/// Resolve a `Location` header value against `current_url`, rejecting any
/// non-HTTP(S) scheme and stripping any `#fragment`.
pub(super) fn resolve_location(current_url: &str, location: &str) -> Result<String, HttpError> {
    let trimmed = location.trim();
    if trimmed.is_empty() {
        return Err(HttpError::Transport(
            "provider returned an empty redirect Location header".into(),
        ));
    }
    // Strip fragment per RFC 9110 before building the next request URI.
    let without_fragment = trimmed.split('#').next().unwrap_or(trimmed);
    let base: Uri = current_url
        .parse()
        .map_err(|err| HttpError::Transport(format!("invalid current URL: {err}")))?;
    let base_scheme = base
        .scheme_str()
        .filter(|s| s.eq_ignore_ascii_case("http") || s.eq_ignore_ascii_case("https"))
        .ok_or_else(|| HttpError::Transport("current URL must use http or https".into()))?;
    let base_authority = base
        .authority()
        .map(|a| a.as_str())
        .ok_or_else(|| HttpError::Transport("current URL is missing an authority".into()))?;

    let resolved = if let Some(rest) = without_fragment.strip_prefix("//") {
        format!("{base_scheme}://{rest}")
    } else if has_uri_scheme(without_fragment) {
        without_fragment.to_string()
    } else if without_fragment.starts_with('/') {
        format!("{base_scheme}://{base_authority}{without_fragment}")
    } else if without_fragment.starts_with('?') {
        let base_path = base.path();
        format!("{base_scheme}://{base_authority}{base_path}{without_fragment}")
    } else {
        let (rel_path, rel_query) = match without_fragment.split_once('?') {
            Some((p, q)) => (p, Some(q)),
            None => (without_fragment, None),
        };
        let base_dir = match base.path().rfind('/') {
            Some(idx) => &base.path()[..=idx],
            None => "/",
        };
        let merged = normalize_dot_segments(&format!("{base_dir}{rel_path}"));
        match rel_query {
            Some(q) => format!("{base_scheme}://{base_authority}{merged}?{q}"),
            None => format!("{base_scheme}://{base_authority}{merged}"),
        }
    };

    // Validate the resolved URI and restrict redirects to HTTP(S) with a host.
    let parsed: Uri = resolved
        .parse()
        .map_err(|err| HttpError::Transport(format!("invalid redirect target URL: {err}")))?;
    let _ = HttpOrigin::from_uri(&parsed)?;
    Ok(resolved)
}

fn has_uri_scheme(value: &str) -> bool {
    let Some((scheme, _)) = value.split_once(':') else {
        return false;
    };
    let mut chars = scheme.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    first.is_ascii_alphabetic()
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
}

fn normalize_dot_segments(path: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    let trailing_slash = path.ends_with('/');
    for seg in path.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    let mut joined = format!("/{}", out.join("/"));
    if trailing_slash && joined.len() > 1 {
        joined.push('/');
    }
    joined
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origin_requires_exact_scheme_host_and_effective_port() {
        let gitea = HttpOrigin::parse("https://git.example.com:3000/api/v1/pulls").unwrap();
        let same = HttpOrigin::parse("HTTPS://GIT.EXAMPLE.COM:3000/other").unwrap();
        let diff_port = HttpOrigin::parse("https://git.example.com:9999/steal").unwrap();
        let diff_scheme = HttpOrigin::parse("http://git.example.com:3000/api/v1/pulls").unwrap();
        let diff_host = HttpOrigin::parse("https://evil.example.com:3000/steal").unwrap();

        assert_eq!(
            gitea, same,
            "scheme and host comparison must be case-insensitive"
        );
        assert_ne!(gitea, diff_port, "different port must not be same origin");
        assert_ne!(gitea, diff_scheme, "scheme change must not be same origin");
        assert_ne!(gitea, diff_host, "different host must not be same origin");

        let default_https = HttpOrigin::parse("https://git.example.com/a").unwrap();
        let explicit_443 = HttpOrigin::parse("https://git.example.com:443/b").unwrap();
        assert_eq!(
            default_https, explicit_443,
            "explicit default port matches implicit"
        );
    }

    #[test]
    fn resolves_relative_and_absolute_locations_and_rejects_non_http_schemes() {
        assert_eq!(
            resolve_location(
                "https://git.example.com:3000/git/api/v1/pulls/1.diff",
                "/raw/1.diff"
            )
            .unwrap(),
            "https://git.example.com:3000/raw/1.diff"
        );
        assert_eq!(
            resolve_location(
                "https://git.example.com:3000/git/api/v1/pulls/1.diff",
                "../2.diff#top"
            )
            .unwrap(),
            "https://git.example.com:3000/git/api/v1/2.diff"
        );
        assert_eq!(
            resolve_location("https://git.example.com:3000/a", "//other.example:8443/b").unwrap(),
            "https://other.example:8443/b"
        );
        assert!(
            resolve_location("https://git.example.com:3000/a", "file:///etc/passwd").is_err(),
            "non-HTTP(S) redirect schemes must be refused"
        );
    }
}
