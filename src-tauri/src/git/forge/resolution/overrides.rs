//! Per-remote forge type and Web/API URL overrides stored in repository-local
//! `.git/config` (`remote.<name>.gitlaneForge` and `remote.<name>.gitlaneWebUrl`).
//!
//! Reading stays pure `libgit2` (offline, zero subprocesses) so both local
//! checkouts and SSH remote repositories via `gitlane-agent` observe identical
//! forge classification and port-preserving web/API roots.

use git2::Repository;

use super::super::ForgeKind;
use super::web_url::{NormalizedWebUrl, parse_web_url_override};

pub(crate) const FORGE_CONFIG_SUFFIX: &str = "gitlaneForge";
pub(crate) const WEB_URL_CONFIG_SUFFIX: &str = "gitlaneWebUrl";

/// Optional per-remote overrides read from `.git/config`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct RemoteForgeOverride {
    pub(crate) forge: Option<ForgeKind>,
    pub(crate) web_url: Option<NormalizedWebUrl>,
}

/// Validate a user-configured forge override key. Only real self-hostable /
/// known forge kinds are accepted; `"other"` and unknown strings are refused.
pub(crate) fn parse_forge_override(raw: &str) -> Result<ForgeKind, String> {
    let trimmed = raw.trim().to_ascii_lowercase();
    match ForgeKind::from_key(&trimmed) {
        Some(
            kind @ (ForgeKind::GitHub
            | ForgeKind::GitLab
            | ForgeKind::Bitbucket
            | ForgeKind::Gitea
            | ForgeKind::Forgejo
            | ForgeKind::AzureDevOps),
        ) => Ok(kind),
        _ => Err(format!(
            "Unsupported forge type '{raw}'. Choose GitHub, GitLab, Bitbucket, Gitea, Forgejo, or Azure DevOps."
        )),
    }
}

/// Read `remote.<name>.gitlaneForge` and `remote.<name>.gitlaneWebUrl` from
/// `repo`'s config. Malformed config values are ignored on read so an external
/// edit to `.git/config` never breaks opening the repository.
pub(crate) fn read_remote_override(repo: &Repository, remote_name: &str) -> RemoteForgeOverride {
    let Ok(config) = repo.config() else {
        return RemoteForgeOverride::default();
    };
    let forge_key = format!("remote.{remote_name}.{FORGE_CONFIG_SUFFIX}");
    let web_key = format!("remote.{remote_name}.{WEB_URL_CONFIG_SUFFIX}");

    let forge = config
        .get_string(&forge_key)
        .ok()
        .and_then(|v| parse_forge_override(&v).ok());
    let web_url = config
        .get_string(&web_key)
        .ok()
        .and_then(|v| parse_web_url_override(&v).ok());

    RemoteForgeOverride { forge, web_url }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    fn temp_repo(tag: &str, url: &str) -> (std::path::PathBuf, Repository) {
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "gitlane-forge-override-{tag}-{}-{n}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let repo = Repository::init(&dir).unwrap();
        repo.remote("origin", url).unwrap();
        (dir, repo)
    }

    #[test]
    fn parse_forge_override_accepts_known_forges_and_rejects_unknowns() {
        assert_eq!(parse_forge_override("gitea").unwrap(), ForgeKind::Gitea);
        assert_eq!(
            parse_forge_override(" Forgejo ").unwrap(),
            ForgeKind::Forgejo
        );
        assert_eq!(parse_forge_override("GITHUB").unwrap(), ForgeKind::GitHub);
        assert_eq!(
            parse_forge_override("azure-devops").unwrap(),
            ForgeKind::AzureDevOps
        );
        assert!(parse_forge_override("other").is_err());
        assert!(parse_forge_override("unknown").is_err());
        assert!(parse_forge_override("").is_err());
    }

    #[test]
    fn read_remote_override_reads_local_config_and_ignores_invalid_values() {
        let (dir, repo) = temp_repo("read", "ssh://git@git.example.com:2222/alice/acme-api.git");
        let mut cfg = repo.config().unwrap();
        cfg.set_str("remote.origin.gitlaneForge", "gitea").unwrap();
        cfg.set_str(
            "remote.origin.gitlaneWebUrl",
            "https://git.example.com:3000/",
        )
        .unwrap();

        let ov = read_remote_override(&repo, "origin");
        assert_eq!(ov.forge, Some(ForgeKind::Gitea));
        assert_eq!(
            ov.web_url.as_ref().map(NormalizedWebUrl::as_str),
            Some("https://git.example.com:3000")
        );

        // Invalid values degrade gracefully to None rather than failing repo open.
        cfg.set_str("remote.origin.gitlaneForge", "invalid-forge")
            .unwrap();
        cfg.set_str("remote.origin.gitlaneWebUrl", "ftp://bad.example")
            .unwrap();
        let bad = read_remote_override(&repo, "origin");
        assert_eq!(bad, RemoteForgeOverride::default());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
