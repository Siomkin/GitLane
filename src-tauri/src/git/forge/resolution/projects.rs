//! Forge-specific repository project & workspace resolution over `remote_entries`.

use git2::Repository;

use super::remote_entries;
use super::repository_path::{
    api_root_for_kind, effective_authority, effective_repo_path_for_kind, remote_api_authority,
};
use crate::git::forge::parsing::remote_host;
use crate::git::forge::{ForgeKind, RemoteApiAuthority};

/// Complete resolved forge target produced from a single libgit2 config read.
/// Keeping authority, API root, project path, and transport authority together
/// prevents TOCTOU drift between validation and API execution.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::git::forge) struct ResolvedProject {
    pub(in crate::git::forge) authority: String,
    pub(in crate::git::forge) api_root: String,
    pub(in crate::git::forge) project: String,
    pub(in crate::git::forge) remote_authority: RemoteApiAuthority,
}

/// Resolve the `(host, project_path)` of the first remote whose forge is
/// `kind` — GitLab, Gitea, Forgejo, or Cursor Origin — or `None` when none is
/// configured. `host` is the API authority (preserving custom ports from HTTP(S)
/// remotes or `gitlaneWebUrl` overrides); `project_path` strips any subpath
/// prefix declared by `gitlaneWebUrl` or inferred for Gitea/Forgejo HTTP remotes.
/// Pure libgit2 read; no network.
#[cfg(test)]
pub fn project_for(path: &str, kind: ForgeKind) -> Option<(String, String)> {
    let repo = crate::git::read::open(path).ok()?;
    resolved_project_for_in(&repo, kind).map(|resolved| (resolved.authority, resolved.project))
}

pub(in crate::git::forge) fn resolved_project_for(
    path: &str,
    kind: ForgeKind,
) -> Option<ResolvedProject> {
    let repo = crate::git::read::open(path).ok()?;
    resolved_project_for_in(&repo, kind)
}

pub(in crate::git::forge) fn resolved_project_for_in(
    repo: &Repository,
    kind: ForgeKind,
) -> Option<ResolvedProject> {
    for entry in remote_entries(repo) {
        let url = entry.url.as_str();
        let Some(bare_host) = remote_host(url) else {
            continue;
        };
        if entry.effective_kind(&bare_host) != Some(kind) {
            continue;
        }
        let web_override = entry.overrides.web_url.as_ref();
        if let Some(project) = effective_repo_path_for_kind(url, Some(kind), web_override) {
            let authority = effective_authority(url, &bare_host, web_override);
            let api_root = api_root_for_kind(url, &bare_host, kind, web_override);
            let remote_authority = remote_api_authority(url, &bare_host, web_override);
            return Some(ResolvedProject {
                authority,
                api_root,
                project,
                remote_authority,
            });
        }
    }
    None
}

/// Resolve the Bitbucket Cloud remote's `(host, workspace, repo_slug)` for
/// `path`, or `None` when no Bitbucket remote is configured (GL-141).
#[cfg(test)]
pub fn bitbucket_repo(path: &str) -> Option<(String, String, String)> {
    let repo = crate::git::read::open(path).ok()?;
    resolved_bitbucket_repo_in(&repo).map(|(resolved, workspace, slug)| {
        (
            crate::git::forge::parsing::authority_hostname(&resolved.authority).to_string(),
            workspace,
            slug,
        )
    })
}

pub(in crate::git::forge) fn resolved_bitbucket_repo(
    path: &str,
) -> Option<(ResolvedProject, String, String)> {
    let repo = crate::git::read::open(path).ok()?;
    resolved_bitbucket_repo_in(&repo)
}

pub(in crate::git::forge) fn resolved_bitbucket_repo_in(
    repo: &Repository,
) -> Option<(ResolvedProject, String, String)> {
    for entry in remote_entries(repo) {
        let url = entry.url.as_str();
        let Some(bare_host) = remote_host(url) else {
            continue;
        };
        if entry.effective_kind(&bare_host) != Some(ForgeKind::Bitbucket) {
            continue;
        }
        let web_override = entry.overrides.web_url.as_ref();
        if let Some((workspace, slug)) =
            effective_repo_path_for_kind(url, Some(ForgeKind::Bitbucket), web_override).and_then(
                |p| {
                    p.split_once('/')
                        .filter(|(w, s)| !w.is_empty() && !s.is_empty())
                        .map(|(w, s)| (w.to_string(), s.to_string()))
                },
            )
        {
            let authority = effective_authority(url, &bare_host, web_override);
            let api_root = api_root_for_kind(url, &bare_host, ForgeKind::Bitbucket, web_override);
            let remote_authority = remote_api_authority(url, &bare_host, web_override);
            let resolved = ResolvedProject {
                authority,
                api_root,
                project: format!("{workspace}/{slug}"),
                remote_authority,
            };
            return Some((resolved, workspace, slug));
        }
    }
    None
}
