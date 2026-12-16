//! `gh repo set-default` resolution: the repository a checkout's pull requests
//! belong to, read from git config without spawning `gh`.

use git2::Repository;

use super::super::ForgeKind;
use super::super::parsing::{classify_host, remote_host};
use super::overrides::read_remote_override;
use super::projects::ResolvedProject;
use super::repository_path::{
    api_root_for_kind, effective_authority, effective_repo_path_for_kind, remote_api_authority,
};
use super::{default_remote_name, ordered_remote_names};

/// Whether `value` is exactly `OWNER/REPO` — two non-empty, non-dot-segment
/// components. `gh_provider` later splits on the first `/`, so an unvalidated
/// `a/b/c` would silently become the repo name `b/c`.
fn is_owner_repo(value: &str) -> bool {
    let mut parts = value.split('/');
    let (Some(owner), Some(repo), None) = (parts.next(), parts.next(), parts.next()) else {
        return false;
    };
    [owner, repo]
        .iter()
        .all(|part| !part.is_empty() && *part != "." && *part != "..")
}

/// The repository `gh repo set-default` bound this checkout to, if any.
///
/// gh writes `remote.<name>.gh-resolved` into the repo's git config with either
/// `base` (that remote *is* the base repository) or an explicit `OWNER/REPO`
/// (the base lives elsewhere — the fork-clone case). The API authority always
/// comes from the annotated remote's own URL, so a self-hosted host and port
/// survive either form.
pub(super) fn gh_resolved_project(repo: &Repository) -> Option<ResolvedProject> {
    let config = repo.config().ok()?;
    for name in ordered_remote_names(repo, default_remote_name(repo).as_deref()) {
        let Ok(resolved) = config.get_string(&format!("remote.{name}.gh-resolved")) else {
            continue;
        };
        let resolved = resolved.trim();
        if resolved.is_empty() {
            continue;
        }
        let Ok(remote) = repo.find_remote(&name) else {
            continue;
        };
        let Ok(url) = remote.url() else {
            continue;
        };
        // `continue`, not `?`: one unparseable annotated remote must not hide a
        // valid `gh-resolved` on a later one.
        let Some(host) = remote_host(url) else {
            continue;
        };
        let overrides = read_remote_override(repo, &name);
        // Only honour the annotation on a remote gh could plausibly own —
        // GitHub, or an unrecognised host that may be GitHub Enterprise (the
        // same fallback `github_project` itself uses). A `gh-resolved` key
        // planted on a GitLab/Bitbucket remote must not redirect PR targeting.
        let effective_kind = overrides.forge.or_else(|| classify_host(&host));
        if !matches!(effective_kind, Some(ForgeKind::GitHub) | None) {
            continue;
        }
        let web_override = overrides.web_url.as_ref();
        let authority = effective_authority(url, &host, web_override);
        let api_root = api_root_for_kind(url, &host, ForgeKind::GitHub, web_override);
        let remote_authority = remote_api_authority(url, &host, web_override);
        // `base` means this remote's own project; anything else is an explicit
        // `OWNER/REPO` pointing at a different repository on the same host.
        let project = if resolved.eq_ignore_ascii_case("base") {
            match effective_repo_path_for_kind(url, Some(ForgeKind::GitHub), web_override) {
                Some(path) => path,
                None => continue,
            }
        } else if is_owner_repo(resolved) {
            resolved.to_string()
        } else {
            continue;
        };
        return Some(ResolvedProject {
            authority,
            api_root,
            project,
            remote_authority,
        });
    }
    None
}
