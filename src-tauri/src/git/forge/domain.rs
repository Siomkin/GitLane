//! Provider-neutral GitHub domain types and internal error categories.
//!
//! These types sit below the Tauri IPC surface. The service/provider boundary
//! keeps stable categories internally; `forge::ipc` maps each variant onto the
//! boundary's `CommandError` (`kind` + `code`, see `git/types/error.rs`).

use super::bounded_output::{CaptureError, CliError};
use super::parsing::ApiAuthority;
use crate::git::types::GithubAccountRef;

pub const GH_PROVIDER: &str = "gh";
/// Account-ref provider tag for a GitLane-owned keychain token.
pub const NATIVE_PROVIDER: &str = "native";
pub const DEFAULT_GITHUB_HOST: &str = "github.com";
pub const GH_UPGRADE_URL: &str = "https://cli.github.com";

#[derive(Clone, Copy, PartialEq, Eq)]
enum AuthSource {
    GhCli,
    NativeToken,
}

fn keychain_token_hint(host: &str, account: Option<&str>, detail: &str) -> String {
    match account {
        Some(login) => format!("GitLane's saved keychain token for @{login} on {host} {detail}"),
        None => format!("GitLane's saved keychain token for {host} {detail}"),
    }
}

const KEYCHAIN_TOKEN_REJECTED_DETAIL: &str = "was rejected (it may be expired, revoked, or lack pull-request access). Update it in Settings → Accounts or switch accounts in Repository → Remote access.";
const KEYCHAIN_TOKEN_PR_PERMISSION_DETAIL: &str = "does not allow pull requests. Grant \"Pull requests: Read\" (or \"Read and write\" to create/merge) on a fine-grained token — or the \"repo\" scope on a classic token — then update it in Settings → Accounts, or switch accounts in Repository → Remote access.";
const KEYCHAIN_TOKEN_SAML_DETAIL: &str = "must be authorized for SAML SSO in GitHub before it can access this organization's pull requests. Authorize it in GitHub, update it in Settings → Accounts, or switch accounts in Repository → Remote access.";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GithubRepository {
    /// The validated API authority provider calls are addressed to — see
    /// [`ApiAuthority`](super::ApiAuthority).
    pub host: ApiAuthority,
    pub owner: String,
    pub name: String,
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

    pub(crate) fn check_pr_push_urls(&self, urls: &[String]) -> Result<(), GithubError> {
        let project = self.repository.project();
        if !urls.is_empty()
            && urls.iter().all(|url| {
                super::resolution::pr_remote::url_matches_target(
                    url,
                    self.repository.host.as_ref(),
                    &project,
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

#[derive(Debug)]
pub enum GithubError {
    ProviderUnavailable {
        provider: String,
    },
    UnsupportedVersion {
        installed: String,
        required: String,
    },
    /// `gh` is installed but GitLane cannot drive it: it is missing a capability
    /// from the baseline, or it printed a version banner we could not read.
    GhUnusable {
        detail: String,
    },
    UnsupportedForge {
        forge: String,
        host: String,
    },
    /// A forge whose pull requests need this computer (a keychain token or the
    /// user's `origin` session), asked for on a remote repository's server.
    UnsupportedOnRemote {
        forge: String,
    },
    /// The forge rejected or lacked credentials. Every provider returns this
    /// (so IPC reports `kind: "auth"`); `hint` carries a non-gh provider's own
    /// wording, and `None` is gh's, built from `host` and `account`.
    NotAuthenticated {
        host: String,
        account: Option<String>,
        hint: Option<String>,
    },
    RepositoryNotFound {
        workdir: String,
    },
    HostMismatch {
        repo_host: String,
        account_host: String,
    },
    PermissionDenied {
        operation: &'static str,
    },
    RateLimited {
        reset_at: Option<String>,
    },
    Network(String),
    InvalidResponse(String),
    CommandFailed(String),
    /// The provider CLI's output could not be captured (too large, a reader
    /// failure). Kept typed so IPC reports `outputTooLarge` / `captureFailed`.
    Capture(CaptureError),
}

impl GithubError {
    /// True when the failure means `gh` simply cannot serve GitHub for us: it is
    /// not installed, is older than the capability baseline, is missing a
    /// capability, or printed a version banner we could not read.
    ///
    /// `gh` is an **optional** dependency — cloning a public repo, committing,
    /// fetching and pushing all work without it, and a user who never opens a
    /// pull request has no reason to install it. So callers that merely
    /// *enumerate* accounts degrade this to "no GitHub accounts" rather than
    /// raising an app-level error that nags from the toolbar and the Accounts
    /// panel. Callers that genuinely need `gh` (listing PRs, signing in) still
    /// surface the message, at the moment the user reaches for GitHub.
    pub fn is_gh_unusable(&self) -> bool {
        match self {
            Self::ProviderUnavailable { provider } => provider == GH_PROVIDER,
            Self::UnsupportedVersion { .. } | Self::GhUnusable { .. } => true,
            _ => false,
        }
    }

    /// Classify a `gh` failure that has no repository context (account
    /// discovery, capability probes): an auth failure names github.com.
    pub(in crate::git::forge) fn from_command(
        operation: &'static str,
        err: impl Into<CliError>,
    ) -> Self {
        Self::classify(operation, DEFAULT_GITHUB_HOST, None, AuthSource::GhCli, err)
    }

    /// Classify a `gh` failure for an operation on `ctx`'s repository: an auth
    /// failure names that repository's host (a GHES host, not github.com) and
    /// the bound account.
    pub(in crate::git::forge) fn from_command_in(
        ctx: &GithubContext,
        operation: &'static str,
        err: impl Into<CliError>,
    ) -> Self {
        let account = ctx.account.as_ref().map(|a| a.login.as_str());
        let source = match ctx.account.as_ref().map(|a| a.provider.as_str()) {
            Some(NATIVE_PROVIDER) => AuthSource::NativeToken,
            _ => AuthSource::GhCli,
        };
        Self::classify(
            operation,
            ctx.repository.host.hostname(),
            account,
            source,
            err,
        )
    }

    fn classify(
        operation: &'static str,
        host: &str,
        account: Option<&str>,
        source: AuthSource,
        err: impl Into<CliError>,
    ) -> Self {
        let err = match err.into() {
            CliError::Capture { error, .. } => return Self::Capture(error),
            CliError::Failed(err) => err,
        };
        let lower = err.to_ascii_lowercase();
        if lower.contains("gh) not found")
            || lower.contains("github cli") && lower.contains("not found")
        {
            Self::ProviderUnavailable {
                provider: GH_PROVIDER.to_string(),
            }
        } else if lower.contains("rate limit") {
            Self::RateLimited { reset_at: None }
        } else if lower.contains("not logged in")
            || lower.contains("authentication")
            || lower.contains("bad credentials")
            || lower.contains("gh auth login")
        {
            let hint = match source {
                AuthSource::NativeToken => Some(keychain_token_hint(
                    host,
                    account,
                    KEYCHAIN_TOKEN_REJECTED_DETAIL,
                )),
                AuthSource::GhCli => None,
            };
            Self::NotAuthenticated {
                host: host.to_string(),
                account: account.map(str::to_string),
                hint,
            }
        } else if source == AuthSource::NativeToken && lower.contains("saml") {
            Self::NotAuthenticated {
                host: host.to_string(),
                account: account.map(str::to_string),
                hint: Some(keychain_token_hint(
                    host,
                    account,
                    KEYCHAIN_TOKEN_SAML_DETAIL,
                )),
            }
        } else if source == AuthSource::NativeToken
            && (lower.contains("gh auth refresh")
                || (lower.contains("needs the") && lower.contains("scope"))
                || lower.contains("resource not accessible by personal access token")
                || lower.contains("resource not accessible by integration"))
        {
            Self::NotAuthenticated {
                host: host.to_string(),
                account: account.map(str::to_string),
                hint: Some(keychain_token_hint(
                    host,
                    account,
                    KEYCHAIN_TOKEN_PR_PERMISSION_DETAIL,
                )),
            }
        } else if lower.contains("permission")
            || lower.contains("forbidden")
            || lower.contains("http 403")
            || lower.contains("resource not accessible")
        {
            Self::PermissionDenied { operation }
        } else if lower.contains("could not resolve host")
            || lower.contains("no such host")
            || lower.contains("network")
            || lower.contains("timed out")
            || lower.contains("connection refused")
        {
            Self::Network(err)
        } else if lower.contains("failed to parse")
            || lower.contains("unexpected")
            || lower.contains("missing")
        {
            Self::InvalidResponse(err)
        } else {
            Self::CommandFailed(err)
        }
    }

    pub fn to_ipc_string(&self) -> String {
        match self {
            Self::ProviderUnavailable { provider } => {
                if provider == GH_PROVIDER {
                    format!(
                        "GitHub CLI (gh) not found on PATH — install it from {GH_UPGRADE_URL} to use pull requests."
                    )
                } else {
                    format!("GitHub provider '{provider}' is not available.")
                }
            }
            Self::UnsupportedVersion {
                installed,
                required,
            } => format!(
                "GitHub CLI version {installed} is unsupported. GitLane requires gh {required} or newer; upgrade from {GH_UPGRADE_URL}."
            ),
            Self::GhUnusable { detail } => detail.clone(),
            Self::UnsupportedOnRemote { forge } => {
                format!("{forge} pull requests are unavailable for remote repositories.")
            }
            Self::UnsupportedForge { forge, host } => {
                let supported = super::service::supported_pr_forges();
                format!(
                    "GitLane supports {supported}; the {forge} remote at {host} isn't supported yet."
                )
            }
            Self::NotAuthenticated {
                hint: Some(hint), ..
            } => hint.clone(),
            Self::NotAuthenticated {
                host,
                account,
                hint: None,
            } => match account {
                Some(login) => format!(
                    "GitHub account @{login} is not authenticated for {host}. Run `gh auth login --hostname {host}` or refresh accounts."
                ),
                None => format!(
                    "No authenticated GitHub account is available for {host}. Run `gh auth login --hostname {host}`."
                ),
            },
            Self::RepositoryNotFound { workdir } => {
                format!(
                    "Could not resolve a GitHub repository for {workdir}. Check that the repo has a GitHub remote."
                )
            }
            Self::HostMismatch {
                repo_host,
                account_host,
            } => format!(
                "The selected account is for {account_host}, but this repository resolves to {repo_host}. Choose an account for the same host before continuing."
            ),
            // Provider-neutral: this variant is produced by both the gh and the
            // GitLab REST paths, so the wording must not name one forge.
            Self::PermissionDenied { operation } => {
                format!(
                    "Permission denied for {operation}. Check the selected account and repository access."
                )
            }
            Self::RateLimited { reset_at } => match reset_at {
                Some(reset) => format!("Rate limit reached. Try again after {reset}."),
                None => "Rate limit reached. Try again later.".to_string(),
            },
            Self::Network(msg) | Self::InvalidResponse(msg) | Self::CommandFailed(msg) => {
                msg.clone()
            }
            Self::Capture(error) => error.to_string(),
        }
    }
}

impl std::fmt::Display for GithubError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.to_ipc_string())
    }
}

impl std::error::Error for GithubError {}

/// A CLI failure with no operation context to classify it by: a typed capture
/// failure stays typed, anything else is the CLI's message verbatim.
impl From<CliError> for GithubError {
    fn from(error: CliError) -> Self {
        match error {
            CliError::Capture { error, .. } => Self::Capture(error),
            CliError::Failed(message) => Self::CommandFailed(message),
        }
    }
}

pub fn host_without_scheme(host: &str) -> String {
    host.trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_end_matches('/')
        .to_ascii_lowercase()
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
