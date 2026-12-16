//! Provider-neutral GitHub domain types and internal error categories.
//!
//! These types sit below the Tauri IPC surface. The service/provider boundary
//! keeps stable categories internally; `forge::ipc` maps each variant onto the
//! boundary's `CommandError` (`kind` + `code`, see `git/types/error.rs`).

mod error;

pub use error::GithubError;

use super::parsing::ApiAuthority;
use crate::git::types::GithubAccountRef;

pub const GH_PROVIDER: &str = "gh";
/// Account-ref provider tag for a GitLane-owned keychain token.
pub const NATIVE_PROVIDER: &str = "native";
pub const DEFAULT_GITHUB_HOST: &str = "github.com";
pub const GH_UPGRADE_URL: &str = "https://cli.github.com";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GithubRepository {
    /// The validated API authority provider calls are addressed to — see
    /// [`ApiAuthority`](super::ApiAuthority).
    pub host: ApiAuthority,
    pub owner: String,
    pub name: String,
}

/// The complete repository identity returned by [`GithubProvider::resolve_repository`]:
/// the repository coordinates, its complete `scheme://authority[subpath]` API root,
/// and the transport authority classification from the same `.git/config` read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedRepository {
    pub repository: GithubRepository,
    pub api_root: String,
    pub(in crate::git::forge) remote_authority: Option<super::RemoteApiAuthority>,
}

/// A repository plus the account authorised to act on it. The fields are
/// deliberately not `pub`: the type is re-exported from `git::forge` because it
/// appears in [`context`](super::context)'s signature, and if a caller out there
/// could build or edit one, it could point a validated provider at a host
/// `validate_repository_authority` never approved — and the provider would then
/// resolve this account's keychain token against it. Constructing one stays the
/// privilege of `service::context`, which is where that check lives.
#[derive(Debug, Clone)]
pub struct GithubContext {
    pub(in crate::git::forge) workdir: String,
    pub(in crate::git::forge) repository: GithubRepository,
    /// Immutable validated `scheme://authority[subpath]` API base URL bound at
    /// context creation time so API calls never re-read mutable git config.
    pub(in crate::git::forge) api_root: String,
    pub(in crate::git::forge) pr_repository_id: String,
    pub(in crate::git::forge) account: Option<GithubAccountRef>,
}

impl GithubContext {
    pub(crate) fn check_pr_repository(&self, expected: &str) -> Result<(), GithubError> {
        if self.pr_repository_id == expected {
            Ok(())
        } else {
            Err(GithubError::CommandFailed(
                "The pull request repository changed. Check the repository and reopen the pull request dialog.".into(),
            ))
        }
    }

    pub(crate) fn check_pr_push_urls(
        &self,
        remote_name: &str,
        urls: &[String],
    ) -> Result<(), GithubError> {
        let project = self.repository.project();
        let web_override = crate::git::read::open(&self.workdir)
            .ok()
            .and_then(|repo| super::read_remote_override(&repo, remote_name).web_url);
        if !urls.is_empty()
            && urls.iter().all(|url| {
                super::resolution::pr_remote::url_matches_target(
                    url,
                    &self.api_root,
                    &project,
                    web_override.as_ref(),
                )
            })
        {
            Ok(())
        } else {
            Err(GithubError::CommandFailed(
                "The selected remote pushes outside the pull request repository.".into(),
            ))
        }
    }
}

impl GithubRepository {
    pub(super) fn project(&self) -> String {
        if self.owner.is_empty() {
            self.name.clone()
        } else {
            format!("{}/{}", self.owner, self.name)
        }
    }
}

pub fn host_without_scheme(host: &str) -> String {
    let lower = host.trim().to_ascii_lowercase();
    lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"))
        .unwrap_or(&lower)
        .trim_end_matches('/')
        .to_string()
}

pub fn normalize_account_ref(account: &GithubAccountRef) -> GithubAccountRef {
    GithubAccountRef {
        provider: account.provider.trim().to_ascii_lowercase(),
        host: host_without_scheme(&account.host),
        account_id: account.account_id.trim().to_string(),
        login: account.login.trim().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_without_scheme_strips_scheme_and_slash() {
        assert_eq!(host_without_scheme("https://GitHub.com/"), "github.com");
        assert_eq!(
            host_without_scheme("HTTPS://Git.Example.com:3000/"),
            "git.example.com:3000"
        );
        assert_eq!(
            host_without_scheme("github.example.com"),
            "github.example.com"
        );
    }

    #[test]
    fn host_mismatch_maps_to_actionable_ipc_string() {
        let err = GithubError::HostMismatch {
            repo_host: "github.example.com".into(),
            account_host: "github.com".into(),
        };
        assert!(err.to_ipc_string().contains("github.example.com"));
        assert!(err.to_ipc_string().contains("github.com"));
    }

    fn test_ctx(host: &str, provider: &str, login: &str) -> GithubContext {
        GithubContext {
            workdir: "/tmp/repo".into(),
            repository: GithubRepository {
                host: ApiAuthority::new(host.into()),
                owner: "org".into(),
                name: "repo".into(),
            },
            api_root: format!("https://{host}"),
            pr_repository_id: format!("{host}/org/repo"),
            account: Some(GithubAccountRef {
                provider: provider.into(),
                host: host.into(),
                account_id: login.into(),
                login: login.into(),
            }),
        }
    }

    #[test]
    fn rejected_keychain_token_on_github_points_to_settings_not_gh_login() {
        let ctx = test_ctx("github.com", NATIVE_PROVIDER, "alice");
        let err = GithubError::from_command_in(
            &ctx,
            "list pull requests",
            "HTTP 401: Bad credentials (https://api.github.com/graphql)\nTry authenticating with: gh auth login -h github.com".to_string(),
        );
        assert!(
            matches!(err, GithubError::NotAuthenticated { .. }),
            "{err:?}"
        );
        let msg = err.to_ipc_string();
        assert!(msg.contains("@alice"), "{msg}");
        assert!(msg.contains("github.com"), "{msg}");
        assert!(msg.contains("Settings → Accounts"), "{msg}");
        assert!(msg.contains("Repository → Remote access"), "{msg}");
        assert!(!msg.contains("gh auth login"), "{msg}");
    }

    #[test]
    fn rejected_keychain_token_on_ghes_write_names_ghes_host() {
        let ctx = test_ctx("ghe.example.com", NATIVE_PROVIDER, "jdoe");
        let err = GithubError::from_command_in(
            &ctx,
            "merge pull request",
            "HTTP 401: Bad credentials (token ghp_secret123)".to_string(),
        );
        assert!(
            matches!(err, GithubError::NotAuthenticated { .. }),
            "{err:?}"
        );
        let msg = err.to_ipc_string();
        assert!(msg.contains("@jdoe"), "{msg}");
        assert!(msg.contains("ghe.example.com"), "{msg}");
        assert!(!msg.contains("github.com"), "{msg}");
        assert!(!msg.contains("gh auth login"), "{msg}");
        assert!(!msg.contains("ghp_secret123"), "{msg}");
    }

    #[test]
    fn missing_scope_on_keychain_token_never_suggests_gh_auth_refresh() {
        let ctx = test_ctx("github.com", NATIVE_PROVIDER, "alice");
        let err = GithubError::from_command_in(
            &ctx,
            "list pull requests",
            "This API operation needs the \"repo\" scope. To request it, run: gh auth refresh -h github.com -s repo".to_string(),
        );
        assert!(
            matches!(err, GithubError::NotAuthenticated { .. }),
            "{err:?}"
        );
        let msg = err.to_ipc_string();
        assert!(msg.contains("@alice"), "{msg}");
        assert!(msg.contains("github.com"), "{msg}");
        assert!(msg.contains("does not allow pull requests"), "{msg}");
        assert!(msg.contains("Pull requests: Read"), "{msg}");
        assert!(msg.contains("\"repo\" scope"), "{msg}");
        assert!(msg.contains("Settings → Accounts"), "{msg}");
        assert!(msg.contains("Repository → Remote access"), "{msg}");
        assert!(!msg.contains("gh auth refresh"), "{msg}");
        assert!(!msg.contains("gh auth login"), "{msg}");
    }

    #[test]
    fn fine_grained_pat_without_pr_permission_proposes_fix() {
        let ctx = test_ctx("github.com", NATIVE_PROVIDER, "alice");
        let err = GithubError::from_command_in(
            &ctx,
            "list pull requests",
            "GraphQL: Resource not accessible by personal access token (repository.pullRequests)"
                .to_string(),
        );
        assert!(
            matches!(err, GithubError::NotAuthenticated { .. }),
            "{err:?}"
        );
        let msg = err.to_ipc_string();
        assert!(msg.contains("@alice"), "{msg}");
        assert!(msg.contains("does not allow pull requests"), "{msg}");
        assert!(msg.contains("Pull requests: Read"), "{msg}");
        assert!(msg.contains("Settings → Accounts"), "{msg}");
        assert!(msg.contains("Repository → Remote access"), "{msg}");
        assert!(!msg.contains("gh auth login"), "{msg}");
    }

    #[test]
    fn gh_cli_account_failure_retains_gh_auth_login_guidance() {
        let ctx = test_ctx("github.com", GH_PROVIDER, "alice");
        let err = GithubError::from_command_in(
            &ctx,
            "list pull requests",
            "HTTP 401: Bad credentials".to_string(),
        );
        let msg = err.to_ipc_string();
        assert!(msg.contains("@alice"), "{msg}");
        assert!(msg.contains("gh auth login --hostname github.com"), "{msg}");
    }

    #[test]
    fn http_403_rate_limit_on_keychain_token_stays_rate_limited() {
        let ctx = test_ctx("github.com", NATIVE_PROVIDER, "alice");
        let err = GithubError::from_command_in(
            &ctx,
            "list pull requests",
            "HTTP 403: API rate limit exceeded for user ID 12345".to_string(),
        );
        assert!(matches!(err, GithubError::RateLimited { .. }), "{err:?}");
    }

    #[test]
    fn saml_sso_403_on_keychain_token_reports_saml_not_missing_pr_permission() {
        let ctx = test_ctx("github.com", NATIVE_PROVIDER, "alice");
        let err = GithubError::from_command_in(
            &ctx,
            "list pull requests",
            "HTTP 403: Resource protected by organization SAML enforcement. You must grant your Personal Access token access to this organization.".to_string(),
        );
        assert!(
            matches!(err, GithubError::NotAuthenticated { .. }),
            "{err:?}"
        );
        let msg = err.to_ipc_string();
        assert!(msg.contains("SAML SSO"), "{msg}");
        assert!(msg.contains("@alice"), "{msg}");
        assert!(!msg.contains("does not allow pull requests"), "{msg}");
        assert!(!msg.contains("gh auth login"), "{msg}");
    }

    #[test]
    fn generic_403_forbidden_on_keychain_token_stays_permission_denied() {
        let ctx = test_ctx("github.com", NATIVE_PROVIDER, "alice");
        let err = GithubError::from_command_in(
            &ctx,
            "merge pull request",
            "HTTP 403: Forbidden".to_string(),
        );
        assert!(
            matches!(
                err,
                GithubError::PermissionDenied {
                    operation: "merge pull request"
                }
            ),
            "{err:?}"
        );
    }
}
