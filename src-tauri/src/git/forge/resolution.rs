//! libgit2-backed configured-remote enumeration and provider resolution.

mod gh_resolved;
pub(crate) mod overrides;
pub(super) mod pr_remote;
mod projects;
pub(crate) mod repository_path;
#[cfg(test)]
mod tests;
pub(crate) mod web_url;

pub(in crate::git::forge) use projects::{
    ResolvedProject, resolved_bitbucket_repo, resolved_bitbucket_repo_in, resolved_project_for,
    resolved_project_for_in,
};
#[cfg(test)]
pub use projects::{bitbucket_repo, project_for};

use git2::Repository;

use gh_resolved::gh_resolved_project;
use overrides::{RemoteForgeOverride, read_remote_override};
use pr_remote::{pr_remotes_for, repository_fingerprint, resolved_pr_project};
use repository_path::{
    api_root_for_kind, effective_authority, effective_repo_path_for_kind,
    effective_web_root_for_kind, remote_api_authority,
};

use super::parsing::{classify_host, credential_host_for_url, remote_host};
use super::{ForgeKind, RemoteForge, RemoteTransportDirection};
use crate::git::types::RepoForge;

pub(super) struct RemoteEntry {
    pub(super) url: String,
    pub(super) overrides: RemoteForgeOverride,
}

impl RemoteEntry {
    pub(super) fn effective_kind(&self, bare_host: &str) -> Option<ForgeKind> {
        self.overrides.forge.or_else(|| classify_host(bare_host))
    }
}

/// Forge summary for the toolbar provider indicator: whether the repo has a
/// remote at all and, if its host is recognised, which forge family it belongs
/// to. Pure libgit2 read — no network or auth probing. `has_remote: false`
/// means no remote URL is configured (the "missing" state); a remote with an
/// unrecognised host yields `has_remote: true` with `kind: None`.
pub fn summary(path: &str) -> RepoForge {
    let mut has_remote = false;
    let mut first_host: Option<String> = None;
    let mut first_web: Option<String> = None;
    if let Ok(repo) = crate::git::read::open(path) {
        // The default push remote comes first, so it drives the reported provider
        // — matching the Remotes panel and the "default push remote drives
        // pull-request availability" copy. The remaining remotes stay in config
        // order as a fallback (e.g. an unrecognised default + a recognised peer).
        for entry in remote_entries(&repo) {
            let url = entry.url.as_str();
            if url.trim().is_empty() {
                continue;
            }
            has_remote = true;
            let Some(bare_host) = remote_host(url) else {
                continue;
            };
            let kind = entry.effective_kind(&bare_host);
            let web_override = entry.overrides.web_url.as_ref();
            let authority = effective_authority(url, &bare_host, web_override);
            let web = remote_web_url(url, &entry.overrides);
            if first_host.is_none() {
                first_host = Some(authority.clone());
                first_web = web.clone();
            }
            if let Some(kind) = kind {
                let remote = RemoteForge {
                    kind,
                    host: authority.clone(),
                };
                let capabilities = super::service::provider_for(Some(&remote))
                    .ok()
                    .map(|provider| provider.identity().capabilities);
                let pr_project = resolved_pr_project(&repo, kind);
                let pr_remotes = pr_project
                    .as_ref()
                    .map(|resolved| pr_remotes_for(&repo, &resolved.api_root, &resolved.project))
                    .unwrap_or_default();
                let pr_remote = pr_remotes.first().cloned();
                return RepoForge {
                    has_remote: true,
                    kind: Some(kind.key().to_string()),
                    forge: Some(kind.label().to_string()),
                    host: Some(authority),
                    web_url: web,
                    capabilities,
                    pr_remote,
                    pr_remotes,
                    pr_repository_id: pr_project.map(|resolved| {
                        repository_fingerprint(&resolved.api_root, &resolved.project)
                    }),
                };
            }
        }
    }
    RepoForge {
        has_remote,
        kind: None,
        forge: None,
        host: first_host,
        web_url: first_web,
        capabilities: None,
        pr_remote: None,
        pr_remotes: Vec::new(),
        pr_repository_id: None,
    }
}

/// Browser URL of the repository `url` points at (`https://host/owner/repo`), or
/// `None` when it names no host or repository path, as a local path doesn't.
pub(crate) fn remote_web_url(url: &str, overrides: &RemoteForgeOverride) -> Option<String> {
    let bare_host = remote_host(url)?;
    let kind = overrides.forge.or_else(|| classify_host(&bare_host));
    let web_override = overrides.web_url.as_ref();
    let path = effective_repo_path_for_kind(url, kind, web_override)?;
    let root = if kind == Some(ForgeKind::CursorOrigin) && web_override.is_none() {
        ForgeKind::CURSOR_ORIGIN_WEB_ROOT.to_string()
    } else {
        effective_web_root_for_kind(url, &bare_host, kind, web_override)
    };
    Some(format!("{root}/{path}"))
}

/// Every configured remote entry — each remote's fetch URL, then its push URL —
/// paired with its `.git/config` forge/Web URL overrides, in default-push-remote
/// first order. The single walk every resolver here shares.
pub(super) fn remote_entries(repo: &Repository) -> Vec<RemoteEntry> {
    let default = default_remote_name(repo);
    let mut entries = Vec::new();
    for name in ordered_remote_names(repo, default.as_deref()) {
        let Ok(remote) = repo.find_remote(&name) else {
            continue;
        };
        let overrides = read_remote_override(repo, &name);
        for url in [remote.url().ok(), remote.pushurl().ok().flatten()]
            .into_iter()
            .flatten()
        {
            entries.push(RemoteEntry {
                url: url.to_string(),
                overrides: overrides.clone(),
            });
        }
    }
    entries
}

/// Remote names with the default push remote first, then the rest in config
/// order.
fn ordered_remote_names(repo: &Repository, default: Option<&str>) -> Vec<String> {
    let Ok(names) = repo.remotes() else {
        return Vec::new();
    };
    let mut all: Vec<String> = (0..names.len())
        .filter_map(|i| names.get(i).ok().flatten().map(|s| s.to_string()))
        .collect();
    if let Some(d) = default
        && let Some(pos) = all.iter().position(|n| n == d)
    {
        let item = all.remove(pos);
        all.insert(0, item);
    }
    all
}

/// The repo's default push remote name: the current branch's upstream remote,
/// else "origin" if configured, else the first remote. Shared by the toolbar
/// provider detection and the Remotes panel's `list_remotes`, so both agree on
/// which remote is "default".
pub(crate) fn default_remote_name(repo: &Repository) -> Option<String> {
    if let Ok(head) = repo.head()
        && let Ok(branch) = head.shorthand()
        && let Ok(buf) = repo.branch_upstream_remote(&format!("refs/heads/{branch}"))
        && let Ok(name) = std::str::from_utf8(&buf)
        && !name.is_empty()
    {
        return Some(name.to_string());
    }
    configured_remote_name(repo)
}

/// "origin" if the repo has it, else whichever remote is listed first. Split
/// out of [`default_remote_name`] so callers that must reject the current
/// branch's upstream can still finish the same walk.
fn configured_remote_name(repo: &Repository) -> Option<String> {
    let names = repo.remotes().ok()?;
    for i in 0..names.len() {
        if matches!(names.get(i), Ok(Some("origin"))) {
            return Some("origin".to_string());
        }
    }
    for i in 0..names.len() {
        if let Ok(Some(name)) = names.get(i) {
            return Some(name.to_string());
        }
    }
    None
}

/// The default remote for a push that cannot target git's "." pseudo-remote.
///
/// A branch tracking another *local* branch makes the upstream ".", which is a
/// real operand for a branch push but destructive for a tag: `push --delete .
/// refs/tags/v1` deletes the local tag and leaves the remote copy for the next
/// fetch to resurrect. Falling through to the same origin/first-remote walk
/// keeps the answer the one git would pick — a repo whose only remote is
/// "upstream" must not be told "origin".
pub fn default_push_remote(path: &str) -> Option<String> {
    let repo = crate::git::read::open(path).ok()?;
    match default_remote_name(&repo) {
        Some(name) if name != "." => Some(name),
        _ => configured_remote_name(&repo),
    }
}

/// The exact credential authority (`host[:port]`) for the URL a named remote
/// uses in `direction`. Fetch never consults a separate push URL; push prefers
/// it and falls back to the fetch URL, matching git's own remote semantics.
/// Ports are preserved because credential helpers scope by protocol +
/// host/port + username; display/provider matching must normalize separately
/// when it wants a portless host.
pub fn remote_credential_host_for(
    path: &str,
    remote: &str,
    direction: RemoteTransportDirection,
) -> Option<String> {
    let repo = crate::git::read::open(path).ok()?;
    let remote = repo.find_remote(remote).ok()?;
    let urls = match direction {
        RemoteTransportDirection::Fetch => [remote.url().ok().map(str::to_string), None],
        RemoteTransportDirection::Push => [
            remote.pushurl().ok().flatten().map(str::to_string),
            remote.url().ok().map(str::to_string),
        ],
    };
    urls.into_iter()
        .flatten()
        .find_map(|url| credential_host_for_url(&url))
}

pub fn detect(path: &str) -> Option<RemoteForge> {
    let repo = crate::git::read::open(path).ok()?;
    // Default push remote first (same ordering as `summary`), so error
    // classification reflects the remote that actually drives the operation
    // rather than whichever remote happens to be listed first in config.
    for entry in remote_entries(&repo) {
        let url = entry.url.as_str();
        let Some(bare_host) = remote_host(url) else {
            continue;
        };
        if let Some(kind) = entry.effective_kind(&bare_host) {
            let host = effective_authority(url, &bare_host, entry.overrides.web_url.as_ref());
            return Some(RemoteForge { kind, host });
        }
    }
    None
}

/// Return the first configured remote's authority (`host[:port]`) even when
/// unclassified, for actionable `UnsupportedForge` errors.
pub(crate) fn first_remote_host(path: &str) -> Option<String> {
    let repo = crate::git::read::open(path).ok()?;
    for entry in remote_entries(&repo) {
        let url = entry.url.as_str();
        if let Some(bare_host) = remote_host(url) {
            return Some(effective_authority(
                url,
                &bare_host,
                entry.overrides.web_url.as_ref(),
            ));
        }
    }
    None
}

/// Resolve the GitHub remote's `(api_authority, owner/repo)` for `path` without
/// invoking `gh`, reading credentials, or making a network request. Known
/// GitHub remotes win; when no configured remote has a recognised forge host,
/// the first parseable remote is retained as a potential GitHub Enterprise
/// Server repository for the gh provider to validate against a bound account.
///
/// HTTP(S) authorities preserve an explicit port. SSH/scp/git remotes return a
/// bare transport hostname because an SSH port is not an HTTPS API port.
#[cfg(test)]
pub fn github_project(path: &str) -> Option<(String, String)> {
    let repo = crate::git::read::open(path).ok()?;
    github_resolved_project_in(&repo).map(|resolved| (resolved.authority, resolved.project))
}

pub(in crate::git::forge) fn github_resolved_project(path: &str) -> Option<ResolvedProject> {
    let repo = crate::git::read::open(path).ok()?;
    github_resolved_project_in(&repo)
}

pub(super) fn github_resolved_project_in(repo: &Repository) -> Option<ResolvedProject> {
    // `gh repo set-default` is the user's explicit answer to "which repository
    // do this checkout's pull requests belong to". It matters most in a fork
    // clone, where `origin` is the fork but PRs live on the parent: picking the
    // first GitHub remote would silently retarget every PR read *and write* to
    // the fork. gh records the choice in git config, so honour it without
    // spawning gh.
    if let Some(resolved) = gh_resolved_project(repo) {
        return Some(resolved);
    }
    let mut unknown = None;
    for entry in remote_entries(repo) {
        let url = entry.url.as_str();
        let Some(bare_host) = remote_host(url) else {
            continue;
        };
        let web_override = entry.overrides.web_url.as_ref();
        let kind = entry.effective_kind(&bare_host);
        let Some(project) = effective_repo_path_for_kind(url, kind, web_override) else {
            continue;
        };
        let authority = effective_authority(url, &bare_host, web_override);
        let api_root = api_root_for_kind(url, &bare_host, ForgeKind::GitHub, web_override);
        let remote_authority = remote_api_authority(url, &bare_host, web_override);
        let resolved = ResolvedProject {
            authority,
            api_root,
            project,
            remote_authority,
        };
        match kind {
            Some(ForgeKind::GitHub) => return Some(resolved),
            None if unknown.is_none() => unknown = Some(resolved),
            _ => {}
        }
    }
    unknown
}
