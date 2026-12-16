//! Provider-specific repository path extraction, Web/API root derivation, and
//! effective authority resolution.

use super::super::parsing::{api_host_for, remote_path};
use super::super::{ForgeKind, RemoteApiAuthority};
use super::web_url::{NormalizedWebUrl, strip_prefix_ascii_ci};

fn is_two_segment_repo_path(path: &str) -> bool {
    let mut parts = path.split('/');
    let (Some(owner), Some(repo), None) = (parts.next(), parts.next(), parts.next()) else {
        return false;
    };
    [owner, repo]
        .iter()
        .all(|seg| !seg.is_empty() && *seg != "." && *seg != "..")
}

fn is_valid_stripped_repo_path(path: &str, is_gitea_family: bool) -> bool {
    if is_gitea_family {
        is_two_segment_repo_path(path)
    } else {
        path.contains('/')
    }
}

/// Split a Gitea/Forgejo repository path into `(subpath_prefix, "owner/repo")`.
///
/// Gitea and Forgejo repositories always live at two-segment `owner/repo`
/// paths; any preceding path segments on a reverse-proxied HTTP(S) remote are
/// the server's web/API subpath prefix (e.g. `git/alice/repo` → `("/git",
/// "alice/repo")`). Rejects single-segment paths and empty/`.`/`..` segments.
pub(crate) fn split_gitea_path(path: &str) -> Option<(String, String)> {
    let segments: Vec<&str> = path.split('/').collect();
    if segments.len() < 2
        || segments
            .iter()
            .any(|seg| seg.is_empty() || *seg == "." || *seg == "..")
    {
        return None;
    }
    let split_at = segments.len() - 2;
    let prefix = if split_at == 0 {
        String::new()
    } else {
        format!("/{}", segments[..split_at].join("/"))
    };
    let project = format!("{}/{}", segments[split_at], segments[split_at + 1]);
    Some((prefix, project))
}

/// Effective web/API root for a remote: explicit `gitlaneWebUrl` override wins
/// (preserving scheme, explicit port, and subpath); otherwise an HTTP(S) remote
/// keeps its own scheme and authority — and for Gitea/Forgejo preserves any
/// reverse-proxy subpath preceding `owner/repo` — while SSH/scp remotes fall
/// back to `https://{bare_host}`.
pub(crate) fn effective_web_root_for_kind(
    remote_url: &str,
    bare_host: &str,
    kind: Option<ForgeKind>,
    web_override: Option<&NormalizedWebUrl>,
) -> String {
    if let Some(overridden) = web_override {
        return overridden.as_str().to_string();
    }
    let trimmed = remote_url.trim();
    let scheme = if strip_prefix_ascii_ci(trimmed, "http://").is_some() {
        "http"
    } else {
        "https"
    };
    match api_host_for(trimmed) {
        Some(authority) => {
            let inferred_prefix = if matches!(kind, Some(ForgeKind::Gitea | ForgeKind::Forgejo)) {
                remote_path(trimmed)
                    .and_then(|path| split_gitea_path(&path))
                    .map(|(prefix, _)| prefix)
                    .unwrap_or_default()
            } else {
                String::new()
            };
            format!("{scheme}://{authority}{inferred_prefix}")
        }
        None => format!("https://{bare_host}"),
    }
}

/// Effective API root used for forge API operations and PR repository identity.
/// Gitea/Forgejo honor plain `http://` remotes and inferred HTTP reverse-proxy
/// subpaths; other forges default to `https://` unless explicitly overridden.
pub(crate) fn api_root_for_kind(
    remote_url: &str,
    bare_host: &str,
    kind: ForgeKind,
    web_override: Option<&NormalizedWebUrl>,
) -> String {
    if matches!(kind, ForgeKind::Gitea | ForgeKind::Forgejo) {
        return effective_web_root_for_kind(remote_url, bare_host, Some(kind), web_override);
    }
    if let Some(overridden) = web_override {
        return overridden.as_str().to_string();
    }
    format!(
        "https://{}",
        effective_authority(remote_url, bare_host, None)
    )
}

/// Effective `owner/repo` (or nested GitLab namespace) path for `remote_url`.
///
/// - When `web_override` carries a reverse-proxy subpath (e.g. `"/git"`), that
///   leading prefix is stripped from `remote_path` when the remaining path is a
///   valid repository path, so `{web_root}/{repo_path}` and API endpoints never
///   double the subpath while preserving owners whose name matches the prefix.
/// - For Gitea/Forgejo without a subpath override, owner and repository come
///   from the final two path segments so reverse-proxy subpaths work out of the
///   box without interfering with GitLab nested namespaces.
pub(crate) fn effective_repo_path_for_kind(
    remote_url: &str,
    kind: Option<ForgeKind>,
    web_override: Option<&NormalizedWebUrl>,
) -> Option<String> {
    let path = remote_path(remote_url)?;
    let is_gitea_family = matches!(kind, Some(ForgeKind::Gitea | ForgeKind::Forgejo));
    if let Some(ov) = web_override {
        let prefix = ov.path_prefix();
        // SSH/SCP remotes do not include an HTTP reverse-proxy prefix. Only
        // strip the configured subpath on HTTP(S) remotes, or on Gitea/Forgejo
        // where `is_two_segment_repo_path` guarantees a 2-segment `owner/repo`
        // cannot lose its owner.
        let may_carry_subpath = api_host_for(remote_url).is_some() || is_gitea_family;
        let candidate = if !prefix.is_empty() && may_carry_subpath {
            let bare_prefix = prefix.trim_start_matches('/');
            let stripped = path
                .strip_prefix(bare_prefix)
                .and_then(|rest| rest.strip_prefix('/'))
                .filter(|rest| is_valid_stripped_repo_path(rest, is_gitea_family))
                .map(str::to_string);
            stripped.unwrap_or(path)
        } else {
            path
        };
        if is_gitea_family && !is_two_segment_repo_path(&candidate) {
            return None;
        }
        return Some(candidate);
    }
    if is_gitea_family {
        return split_gitea_path(&path).map(|(_, project)| project);
    }
    Some(path)
}

/// Effective API authority (`host[:port]`) for a remote: override authority
/// first, then HTTP(S) remote authority, else `bare_host`.
pub(crate) fn effective_authority(
    remote_url: &str,
    bare_host: &str,
    web_override: Option<&NormalizedWebUrl>,
) -> String {
    if let Some(overridden) = web_override {
        return overridden.authority().to_string();
    }
    api_host_for(remote_url).unwrap_or_else(|| bare_host.to_string())
}

/// Transport-level API authority distinction for a resolved remote entry.
pub(crate) fn remote_api_authority(
    remote_url: &str,
    bare_host: &str,
    web_override: Option<&NormalizedWebUrl>,
) -> RemoteApiAuthority {
    if let Some(overridden) = web_override {
        return RemoteApiAuthority::Http(overridden.authority().to_string());
    }
    match api_host_for(remote_url) {
        Some(authority) => RemoteApiAuthority::Http(authority),
        None => RemoteApiAuthority::TransportHost(bare_host.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::super::web_url::parse_web_url_override;
    use super::*;

    #[test]
    fn effective_repo_path_strips_reverse_proxy_subpath_without_doubling() {
        let ov = parse_web_url_override("https://git.example.com:3000/git").unwrap();
        assert_eq!(
            effective_repo_path_for_kind(
                "https://git.example.com:3000/git/alice/acme-api.git",
                Some(ForgeKind::Gitea),
                Some(&ov)
            )
            .as_deref(),
            Some("alice/acme-api")
        );
        // SSH remote often omits the HTTP reverse-proxy prefix.
        assert_eq!(
            effective_repo_path_for_kind(
                "ssh://git@git.example.com:2222/alice/acme-api.git",
                Some(ForgeKind::Gitea),
                Some(&ov)
            )
            .as_deref(),
            Some("alice/acme-api")
        );
        // Subpath matching is case-sensitive so `/Git` is never treated as `/git`.
        assert_eq!(
            effective_repo_path_for_kind(
                "https://git.example.com:3000/Git/alice/acme-api.git",
                Some(ForgeKind::Gitea),
                Some(&ov)
            ),
            None
        );
        // When the repository owner shares the same name as the reverse-proxy
        // subpath (`git/repo` with `/git`), preserve the valid `owner/repo` path.
        let root_git_ov = parse_web_url_override("https://git.example.com/git").unwrap();
        assert_eq!(
            effective_repo_path_for_kind(
                "git@git.example.com:git/repo.git",
                Some(ForgeKind::Gitea),
                Some(&root_git_ov)
            )
            .as_deref(),
            Some("git/repo")
        );
        assert_eq!(
            effective_repo_path_for_kind(
                "https://git.example.com/git/git/repo.git",
                Some(ForgeKind::Gitea),
                Some(&root_git_ov)
            )
            .as_deref(),
            Some("git/repo")
        );
        // Nested GitLab SSH path whose top-level group matches the HTTP subpath
        // must keep the top-level group intact (SSH does not carry HTTP subpaths).
        let gitlab_ov = parse_web_url_override("https://code.example.com/gitlab").unwrap();
        assert_eq!(
            effective_repo_path_for_kind(
                "git@code.example.com:gitlab/platform/api.git",
                Some(ForgeKind::GitLab),
                Some(&gitlab_ov)
            )
            .as_deref(),
            Some("gitlab/platform/api")
        );
        assert_eq!(
            effective_repo_path_for_kind(
                "https://code.example.com/gitlab/gitlab/platform/api.git",
                Some(ForgeKind::GitLab),
                Some(&gitlab_ov)
            )
            .as_deref(),
            Some("gitlab/platform/api")
        );
    }
}
