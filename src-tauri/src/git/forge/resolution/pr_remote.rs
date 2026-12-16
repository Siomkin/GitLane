//! Match the active PR provider's resolved target repository back to the
//! configured git remote whose effective push URLs all land there.
//!
//! Pure libgit2 read — no network, no tokens. `CreatePrDialog` uses this to
//! ensure auto-publishing a branch lands only in the repository that
//! `create_pr` submits a bare `--head <branch>` against.

use std::fmt::Write as _;

use git2::Repository;
use sha2::{Digest, Sha256};

use super::super::ForgeKind;
use super::super::parsing::{
    api_host_for, authority_port, remote_host, remote_path, unbracketed_hostname,
};
use super::overrides::read_remote_override;
use super::web_url::{NormalizedWebUrl, normalize_web_root_for_id, parse_web_url_override};
use super::{
    ResolvedProject, default_remote_name, github_resolved_project_in, ordered_remote_names,
    resolved_bitbucket_repo_in, resolved_project_for_in,
};

/// Every configured remote name (default remote first, then config order)
/// whose effective push URLs (`pushurl` entries, else `url` entries, after
/// applying Git's `url.<base>.pushInsteadOf` and `url.<base>.insteadOf`
/// rewrites) all match the repository resolved by the active PR provider.
/// Empty when no configured remote pushes exclusively to that repository.
pub(super) fn pr_remotes_for(
    repo: &Repository,
    target_api_root: &str,
    target_project: &str,
) -> Vec<String> {
    let Ok(cfg) = repo.config() else {
        return Vec::new();
    };
    let mut matching = Vec::new();
    for name in ordered_remote_names(repo, default_remote_name(repo).as_deref()) {
        let Some((urls, is_explicit_pushurl)) = effective_push_urls(repo, &cfg, &name) else {
            continue;
        };
        let web_override = read_remote_override(repo, &name).web_url;
        if !urls.is_empty()
            && urls.iter().all(|url| {
                // Anonymous remotes apply libgit2's URL rewrites without touching config.
                let Ok(remote) = repo.remote_anonymous(url) else {
                    return false;
                };
                let effective = if is_explicit_pushurl {
                    remote.url().ok()
                } else {
                    remote
                        .pushurl()
                        .ok()
                        .flatten()
                        .or_else(|| remote.url().ok())
                };
                effective.is_some_and(|url| {
                    url_matches_target(url, target_api_root, target_project, web_override.as_ref())
                })
            })
        {
            matching.push(name);
        }
    }
    matching
}

fn effective_push_urls(
    repo: &Repository,
    cfg: &git2::Config,
    name: &str,
) -> Option<(Vec<String>, bool)> {
    let push_urls = configured_multivar(cfg, &format!("remote.{name}.pushurl"))?;
    if !push_urls.is_empty() {
        return Some((push_urls, true));
    }
    let fetch_urls = configured_multivar(cfg, &format!("remote.{name}.url"))?;
    if !fetch_urls.is_empty() {
        return Some((fetch_urls, false));
    }
    let fallback = repo
        .find_remote(name)
        .ok()
        .and_then(|remote| remote.url().ok().map(str::to_string))
        .into_iter()
        .collect();
    Some((fallback, false))
}

fn configured_multivar(cfg: &git2::Config, key: &str) -> Option<Vec<String>> {
    let mut entries = match cfg.multivar(key, None) {
        Ok(entries) => entries,
        Err(err) if err.code() == git2::ErrorCode::NotFound => return Some(Vec::new()),
        Err(_) => return None,
    };
    let mut urls = Vec::new();
    while let Some(entry) = entries.next() {
        let entry = entry.ok()?;
        let value = entry.value().ok()?;
        if !value.trim().is_empty() {
            urls.push(value.to_string());
        }
    }
    Some(urls)
}

fn effective_port(authority: &str, scheme: &str) -> Option<u16> {
    let default_port = if scheme == "http" { "80" } else { "443" };
    authority_port(authority)
        .unwrap_or(default_port)
        .parse::<u16>()
        .ok()
}

fn web_roots_match(left: &NormalizedWebUrl, right: &NormalizedWebUrl) -> bool {
    left.scheme() == right.scheme()
        && unbracketed_hostname(left.authority())
            .eq_ignore_ascii_case(unbracketed_hostname(right.authority()))
        && effective_port(left.authority(), left.scheme())
            .is_some_and(|p| effective_port(right.authority(), right.scheme()) == Some(p))
        && left.path_prefix() == right.path_prefix()
}

fn strip_subpath_prefix<'a>(path: &'a str, path_prefix: &str) -> Option<&'a str> {
    let bare_prefix = path_prefix.trim_start_matches('/');
    path.strip_prefix(bare_prefix)?.strip_prefix('/')
}

pub(in crate::git::forge) fn url_matches_target(
    url: &str,
    target_api_root: &str,
    target_project: &str,
    remote_web_override: Option<&NormalizedWebUrl>,
) -> bool {
    let Ok(target) = parse_web_url_override(target_api_root) else {
        return false;
    };
    if let Some(overridden) = remote_web_override
        && !web_roots_match(overridden, &target)
    {
        return false;
    }
    let Some(bare_host) = remote_host(url) else {
        return false;
    };
    if !unbracketed_hostname(&bare_host)
        .eq_ignore_ascii_case(unbracketed_hostname(target.authority()))
    {
        return false;
    }
    let Some(raw_path) = remote_path(url) else {
        return false;
    };
    let Some(push_authority) = api_host_for(url) else {
        // SSH and git transport ports do not identify the forge's HTTP API.
        // Reverse-proxied SSH remotes commonly omit the HTTP subpath prefix,
        // while an SSH URL that carries the exact same subpath is also valid.
        if raw_path.eq_ignore_ascii_case(target_project) {
            return true;
        }
        return !target.path_prefix().is_empty()
            && strip_subpath_prefix(&raw_path, target.path_prefix())
                .is_some_and(|rest| rest.eq_ignore_ascii_case(target_project));
    };
    let push_scheme = if url
        .trim_start()
        .get(..7)
        .is_some_and(|s| s.eq_ignore_ascii_case("http://"))
    {
        "http"
    } else {
        "https"
    };
    if push_scheme != target.scheme() {
        return false;
    }
    if !effective_port(&push_authority, push_scheme)
        .is_some_and(|port| effective_port(target.authority(), target.scheme()) == Some(port))
    {
        return false;
    }
    if target.path_prefix().is_empty() {
        raw_path.eq_ignore_ascii_case(target_project)
    } else {
        strip_subpath_prefix(&raw_path, target.path_prefix())
            .is_some_and(|rest| rest.eq_ignore_ascii_case(target_project))
    }
}

pub(in crate::git::forge) fn repository_fingerprint(api_root: &str, project: &str) -> String {
    let mut digest = Sha256::new();
    digest.update(normalize_web_root_for_id(api_root));
    digest.update([0]);
    digest.update(project);
    let bytes = digest.finalize();
    let mut hex = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

pub(super) fn resolved_pr_project(repo: &Repository, kind: ForgeKind) -> Option<ResolvedProject> {
    match kind {
        ForgeKind::GitHub => github_resolved_project_in(repo),
        ForgeKind::GitLab | ForgeKind::Gitea | ForgeKind::Forgejo | ForgeKind::CursorOrigin => {
            resolved_project_for_in(repo, kind)
        }
        ForgeKind::Bitbucket => {
            let (resolved, _, _) = resolved_bitbucket_repo_in(repo)?;
            if !resolved.authority.eq_ignore_ascii_case("bitbucket.org") {
                return None;
            }
            Some(resolved)
        }
        ForgeKind::AzureDevOps | ForgeKind::Other => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::forge::resolution::tests::TempRepo;
    use crate::git::forge::{github_project, summary};

    fn block_on<T>(future: impl std::future::Future<Output = T>) -> T {
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(future)
    }

    #[test]
    fn pr_push_matches_effective_http_ports_and_ignores_ssh_transport_port() {
        for (url, target, matches) in [
            ("https://gitlab.com/group/app.git", "gitlab.com:443", true),
            ("https://gitlab.com:443/group/app.git", "gitlab.com", true),
            ("https://gitlab.com:8443/group/app.git", "gitlab.com", false),
            ("https://gitlab.com/group/app.git", "gitlab.com:8443", false),
            (
                "https://gitlab.com:8443/group/app.git",
                "gitlab.com:8443",
                true,
            ),
            ("http://gitlab.com/group/app.git", "gitlab.com", false),
            ("http://gitlab.com:443/group/app.git", "gitlab.com", false),
            (
                "http://gitlab.com:8443/group/app.git",
                "gitlab.com:8443",
                false,
            ),
            (
                "ssh://git@gitlab.com:2222/group/app.git",
                "gitlab.com:8443",
                true,
            ),
        ] {
            let target_root = format!("https://{target}");
            assert_eq!(
                url_matches_target(url, &target_root, "group/app", None),
                matches,
                "{url} vs {target}"
            );
        }
    }

    #[test]
    fn pr_remote_fails_closed_when_a_push_url_is_not_valid_utf8() {
        use std::io::Write as _;

        let repo = TempRepo::init("pr-remote-non-utf8", "https://github.com/me/app.git");
        let mut config = std::fs::OpenOptions::new()
            .append(true)
            .open(repo.0.join(".git/config"))
            .unwrap();
        config
            .write_all(b"\n[remote \"origin\"]\n\tpushurl = https://github.com/me/app.git\n\tpushurl = /tmp/\xff\n")
            .unwrap();
        assert_eq!(summary(repo.0.to_str().unwrap()).pr_remote, None);
    }

    #[test]
    fn pr_publish_rechecks_git_push_urls_after_the_dialog_resolves() {
        let repo = TempRepo::init("pr-publish-recheck", "https://github.com/team/app.git");
        let path = repo.0.to_str().unwrap();
        let original = summary(path);
        assert_eq!(original.pr_remote.as_deref(), Some("origin"));

        let opened = Repository::open(&repo.0).unwrap();
        let mut cfg = opened.config().unwrap();
        for owner in ["fork", "team"] {
            cfg.set_str(
                &format!("url.https://github.com/{owner}/.pushInsteadOf"),
                "https://github.com/team/",
            )
            .unwrap();
        }
        assert_eq!(summary(path).pr_remote, None);

        let error = block_on(crate::commands::remotes::publish_branch(
            path.into(),
            "feature".into(),
            String::new(),
            "origin/feature".into(),
            Some("origin".into()),
            original.pr_repository_id,
            None,
        ))
        .unwrap_err();
        assert_eq!(error.kind, crate::git::types::CommandErrorKind::Forge);
        assert!(
            error
                .message
                .contains("pushes outside the pull request repository")
        );
    }

    #[test]
    fn pr_create_rejects_repository_changed_by_published_tracking() {
        let repo = TempRepo::init("pr-create-after-publish", "https://github.com/team/app.git");
        let path = repo.0.to_str().unwrap();
        let opened = Repository::open(&repo.0).unwrap();
        opened
            .remote_set_pushurl("origin", Some("https://github.com/fork/app.git"))
            .unwrap();
        opened
            .remote("publish", "https://github.com/fork/app.git")
            .unwrap();
        opened
            .remote_set_pushurl("publish", Some("https://github.com/team/app.git"))
            .unwrap();
        let sig = git2::Signature::now("GitLane", "tests@example.invalid").unwrap();
        let tree_id = opened.treebuilder(None).unwrap().write().unwrap();
        let tree = opened.find_tree(tree_id).unwrap();
        opened
            .commit(Some("HEAD"), &sig, &sig, "Initial commit", &tree, &[])
            .unwrap();
        let original = summary(path);
        assert_eq!(original.pr_remote.as_deref(), Some("publish"));

        let branch = opened.head().unwrap().shorthand().unwrap().to_string();
        let mut cfg = opened.config().unwrap();
        cfg.set_str(&format!("branch.{branch}.remote"), "publish")
            .unwrap();
        cfg.set_str(
            &format!("branch.{branch}.merge"),
            &format!("refs/heads/{branch}"),
        )
        .unwrap();
        assert_eq!(github_project(path).unwrap().1, "fork/app");

        let error = block_on(crate::commands::pulls::create_pull_request(
            path.into(),
            crate::git::types::PrCreateInput {
                pr_repository_id: original.pr_repository_id,
                base: "develop".into(),
                head: branch,
                title: String::new(),
                body: String::new(),
                draft: false,
                reviewers: Vec::new(),
            },
            None,
        ))
        .unwrap_err();
        assert_eq!(error.kind, crate::git::types::CommandErrorKind::Forge);
        assert!(error.message.contains("pull request repository changed"));
    }

    #[test]
    fn pr_publish_accepts_valid_subpath_and_plain_http_gitea_remotes_and_rejects_mismatches() {
        // 1. HTTPS reverse-proxy subpath remote with explicit web-root override.
        let subpath_repo = TempRepo::init(
            "pr-publish-subpath-override",
            "https://git.example.com/git/alice/repo.git",
        );
        {
            let opened = Repository::open(&subpath_repo.0).unwrap();
            let mut cfg = opened.config().unwrap();
            cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
            cfg.set_str("remote.origin.gitlaneWebUrl", "https://git.example.com/git")
                .unwrap();
        }
        let path = subpath_repo.0.to_str().unwrap();
        let info = summary(path);
        assert_eq!(info.pr_remote.as_deref(), Some("origin"));
        let (_, ctx) = crate::git::forge::context(path, None).unwrap();
        assert!(
            ctx.check_pr_repository(info.pr_repository_id.as_deref().unwrap())
                .is_ok()
        );
        assert!(
            ctx.check_pr_push_urls(
                "origin",
                &["https://git.example.com/git/alice/repo.git".into()]
            )
            .is_ok()
        );
        for bad_dest in [
            "https://git.example.com/other/alice/repo.git",
            "https://git.example.com/Git/alice/repo.git",
            "https://git.example.com/alice/repo.git",
            "https://git.example.com/git/fork/repo.git",
            "http://git.example.com/git/alice/repo.git",
            "https://git.example.com:8443/git/alice/repo.git",
        ] {
            assert!(
                ctx.check_pr_push_urls("origin", &[bad_dest.into()])
                    .is_err(),
                "{bad_dest} must be rejected"
            );
        }
        // Hostnames stay case-insensitive while subpath prefixes match exactly.
        assert!(
            ctx.check_pr_push_urls(
                "origin",
                &["https://Git.Example.COM/git/alice/repo.git".into()]
            )
            .is_ok()
        );
        let wrong_case_override = parse_web_url_override("https://git.example.com/Git").unwrap();
        assert!(!url_matches_target(
            "https://git.example.com/git/alice/repo.git",
            "https://git.example.com/git",
            "alice/repo",
            Some(&wrong_case_override),
        ));

        // 2. Plain HTTP remote with explicit HTTP override.
        let http_override_repo = TempRepo::init(
            "pr-publish-http-override",
            "http://git.lan:3000/git/alice/repo.git",
        );
        {
            let opened = Repository::open(&http_override_repo.0).unwrap();
            let mut cfg = opened.config().unwrap();
            cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
            cfg.set_str("remote.origin.gitlaneWebUrl", "http://git.lan:3000/git")
                .unwrap();
        }
        let http_path = http_override_repo.0.to_str().unwrap();
        let http_info = summary(http_path);
        assert_eq!(http_info.pr_remote.as_deref(), Some("origin"));
        let (_, http_ctx) = crate::git::forge::context(http_path, None).unwrap();
        assert!(
            http_ctx
                .check_pr_push_urls("origin", &["http://git.lan:3000/git/alice/repo.git".into()])
                .is_ok()
        );
        assert!(
            http_ctx
                .check_pr_push_urls(
                    "origin",
                    &["https://git.lan:3000/git/alice/repo.git".into()]
                )
                .is_err()
        );

        // 3. Plain HTTP Gitea subpath remote with NO gitlaneWebUrl override.
        let inferred_repo = TempRepo::init(
            "pr-publish-inferred-subpath",
            "http://git.lan:3000/git/alice/repo.git",
        );
        {
            let opened = Repository::open(&inferred_repo.0).unwrap();
            let mut cfg = opened.config().unwrap();
            cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
        }
        let inferred_path = inferred_repo.0.to_str().unwrap();
        let inferred_info = summary(inferred_path);
        assert_eq!(inferred_info.pr_remote.as_deref(), Some("origin"));
        let (_, inferred_ctx) = crate::git::forge::context(inferred_path, None).unwrap();
        assert!(
            inferred_ctx
                .check_pr_push_urls("origin", &["http://git.lan:3000/git/alice/repo.git".into()])
                .is_ok()
        );
        assert!(
            inferred_ctx
                .check_pr_push_urls(
                    "origin",
                    &["http://git.lan:3000/other/alice/repo.git".into()]
                )
                .is_err()
        );

        // 4. pushInsteadOf redirecting a subpath remote to another subpath is rejected by publish_branch.
        {
            let opened = Repository::open(&subpath_repo.0).unwrap();
            let mut cfg = opened.config().unwrap();
            cfg.set_str(
                "url.https://git.example.com/other/.pushInsteadOf",
                "https://git.example.com/git/",
            )
            .unwrap();
        }
        let err = block_on(crate::commands::remotes::publish_branch(
            path.into(),
            "feature".into(),
            String::new(),
            "origin/feature".into(),
            Some("origin".into()),
            info.pr_repository_id,
            None,
        ))
        .unwrap_err();
        assert_eq!(err.kind, crate::git::types::CommandErrorKind::Forge);
        assert!(
            err.message
                .contains("pushes outside the pull request repository")
        );
    }
}
