//! HTTP(S) Web/API base URL parsing, authority/port validation, and canonical
//! root normalization for self-hosted forge overrides.

use super::super::parsing::{authority_hostname, authority_port};

/// Validated HTTP(S) Web/API base URL override (scheme + host[:port] + optional
/// subpath, with no trailing slash, userinfo, query, or fragment).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NormalizedWebUrl {
    raw: String,
    scheme: String,
    authority: String,
    path_prefix: String,
}

impl NormalizedWebUrl {
    /// Canonical `scheme://authority[path_prefix]` string without a trailing slash.
    pub(crate) fn as_str(&self) -> &str {
        &self.raw
    }

    /// Lowercase `host[:port]` authority.
    pub(crate) fn authority(&self) -> &str {
        &self.authority
    }

    /// Optional reverse-proxy path prefix (either `""` or `"/prefix"` without a
    /// trailing slash).
    pub(crate) fn path_prefix(&self) -> &str {
        &self.path_prefix
    }

    /// Scheme (`"http"` or `"https"`).
    pub(crate) fn scheme(&self) -> &str {
        &self.scheme
    }
}

/// Validate and normalize an HTTP(S) Web/API base URL override.
///
/// Rejects non-HTTP(S) schemes, embedded userinfo/credentials, queries,
/// fragments, control/whitespace characters, empty hosts, and invalid ports.
pub(crate) fn parse_web_url_override(raw: &str) -> Result<NormalizedWebUrl, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Web URL cannot be empty.".into());
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) || trimmed.contains('\\') {
        return Err("Web URL cannot contain spaces, backslashes, or control characters.".into());
    }
    if trimmed.contains('?') || trimmed.contains('#') {
        return Err("Web URL cannot include a query string or fragment.".into());
    }

    let (scheme, rest) = if let Some(rest) = strip_prefix_ascii_ci(trimmed, "https://") {
        ("https", rest)
    } else if let Some(rest) = strip_prefix_ascii_ci(trimmed, "http://") {
        ("http", rest)
    } else {
        return Err("Web URL must start with https:// or http://.".into());
    };

    let (authority_raw, path_raw) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, ""),
    };

    if authority_raw.is_empty() {
        return Err("Web URL must include a host name.".into());
    }
    if authority_raw.contains('@') {
        return Err("Web URL cannot contain credentials or a username.".into());
    }

    let authority = authority_raw.to_ascii_lowercase();
    validate_authority(&authority)?;

    let path_trimmed = path_raw.trim_end_matches('/');
    let path_prefix = if path_trimmed.is_empty() {
        String::new()
    } else {
        let relative = path_trimmed.strip_prefix('/').unwrap_or(path_trimmed);
        if relative
            .split('/')
            .any(|seg| seg.is_empty() || seg == "." || seg == "..")
        {
            return Err("Web URL path cannot contain empty, '.', or '..' path segments.".into());
        }
        path_trimmed.to_string()
    };

    let raw = format!("{scheme}://{authority}{path_prefix}");
    Ok(NormalizedWebUrl {
        raw,
        scheme: scheme.to_string(),
        authority,
        path_prefix,
    })
}

pub(super) fn strip_prefix_ascii_ci<'a>(input: &'a str, prefix: &str) -> Option<&'a str> {
    let head = input.get(..prefix.len())?;
    if head.eq_ignore_ascii_case(prefix) {
        Some(&input[prefix.len()..])
    } else {
        None
    }
}

fn validate_authority(authority: &str) -> Result<(), String> {
    if authority.starts_with('[') {
        let Some(close) = authority.find(']') else {
            return Err("Web URL has an unclosed IPv6 address bracket.".into());
        };
        let host_inner = &authority[1..close];
        if host_inner.is_empty()
            || !host_inner
                .chars()
                .all(|c| c.is_ascii_hexdigit() || matches!(c, ':' | '.' | '%' | '-' | '_'))
        {
            return Err("Web URL has an invalid IPv6 host.".into());
        }
        let suffix = &authority[close + 1..];
        if !suffix.is_empty() {
            let Some(port_str) = suffix.strip_prefix(':') else {
                return Err("Web URL has invalid characters after the IPv6 host.".into());
            };
            validate_port(port_str)?;
        }
        return Ok(());
    }

    let host = authority_hostname(authority);
    if host.is_empty()
        || !host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))
    {
        return Err("Web URL host is invalid.".into());
    }
    if let Some(port_str) = authority_port(authority) {
        validate_port(port_str)?;
    }
    Ok(())
}

fn validate_port(port_str: &str) -> Result<(), String> {
    match port_str.parse::<u16>() {
        Ok(port) if port > 0 => Ok(()),
        _ => Err(format!(
            "Web URL port '{port_str}' must be between 1 and 65535."
        )),
    }
}

/// Format an authority for URL interpolation, bracketing bare IPv6 literals
/// (e.g. `"::1"` → `"[::1]"`).
fn url_safe_authority(authority: &str) -> String {
    let lower = authority.trim().to_ascii_lowercase();
    if !lower.starts_with('[') && lower.contains(':') && authority_port(&lower).is_none() {
        format!("[{lower}]")
    } else {
        lower
    }
}

/// Replace the authority portion of a normalized `scheme://authority[subpath]`
/// root with `authority`, preserving scheme and reverse-proxy subpath.
pub(crate) fn web_root_with_authority(web_root: &str, authority: &str) -> String {
    let formatted = url_safe_authority(authority);
    if let Ok(parsed) = parse_web_url_override(web_root) {
        return format!(
            "{}://{}{}",
            parsed.scheme(),
            formatted,
            parsed.path_prefix()
        );
    }
    format!("https://{formatted}")
}

/// Canonical lowercase scheme + authority + preserved subpath (no trailing `/`)
/// for repository identity hashing.
pub(crate) fn normalize_web_root_for_id(web_root: &str) -> String {
    if let Ok(parsed) = parse_web_url_override(web_root) {
        return parsed.as_str().to_string();
    }
    web_root.trim().trim_end_matches('/').to_ascii_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_web_url_override_preserves_scheme_port_and_subpath() {
        let parsed = parse_web_url_override("HTTPS://Git.Example.COM:3000/").unwrap();
        assert_eq!(parsed.as_str(), "https://git.example.com:3000");
        assert_eq!(parsed.scheme(), "https");
        assert_eq!(parsed.authority(), "git.example.com:3000");
        assert_eq!(parsed.path_prefix(), "");

        let subpath = parse_web_url_override("http://git.lan:3000/git/").unwrap();
        assert_eq!(subpath.as_str(), "http://git.lan:3000/git");
        assert_eq!(subpath.scheme(), "http");
        assert_eq!(subpath.authority(), "git.lan:3000");
        assert_eq!(subpath.path_prefix(), "/git");

        let ipv6 = parse_web_url_override("https://[::1]:8443").unwrap();
        assert_eq!(ipv6.authority(), "[::1]:8443");
    }

    #[test]
    fn parse_web_url_override_rejects_unsafe_or_malformed_inputs() {
        for bad in [
            "",
            "ssh://git.example.com:2222",
            "javascript:alert(1)",
            "https://user:pass@git.example.com:3000",
            "https://alice@git.example.com:3000",
            "https://git.example.com:3000?a=1",
            "https://git.example.com:3000#frag",
            "https://git.example.com:0",
            "https://git.example.com:99999",
            "https://git.example.com:abc",
            "https://git.example.com/../../etc",
            "https://git.example.com/git/.",
            "https://git.example.com/git//sub",
            "https://evil.com\\.git.example.com",
            "https://git.example.com;bad",
            "https://[bad!ip]:3000",
            "https://git.example.com /path",
        ] {
            assert!(
                parse_web_url_override(bad).is_err(),
                "expected error for {bad:?}"
            );
        }
    }

    #[test]
    fn web_root_with_authority_brackets_bare_ipv6_literals() {
        assert_eq!(
            web_root_with_authority("https://[::1]/git", "::1"),
            "https://[::1]/git"
        );
        assert_eq!(
            web_root_with_authority("https://[::1]", "[::1]:8443"),
            "https://[::1]:8443"
        );
    }
}
