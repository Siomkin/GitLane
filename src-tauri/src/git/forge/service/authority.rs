//! Repository-to-account API authority validation.

use crate::git::forge;
use crate::git::forge::domain::{GithubError, GithubRepository, ResolvedRepository};
use crate::git::types::GithubAccountRef;

/// Validate and bind the API authority and complete API root carried into
/// provider operations.
///
/// HTTP(S) remotes (and explicit `gitlaneWebUrl` overrides) have an exact API
/// authority, so an explicit port is part of the security boundary. SSH/scp
/// remotes carry only a transport hostname; if that hostname matches the
/// account hostname, the account's HTTPS authority (including its API port)
/// becomes the context authority and updates the validated API root.
pub(super) fn validate_repository_authority(
    resolved: ResolvedRepository,
    account: Option<&GithubAccountRef>,
) -> Result<(GithubRepository, String), GithubError> {
    let ResolvedRepository {
        mut repository,
        api_root,
        remote_authority: remote,
    } = resolved;

    let Some(account) = account else {
        if let Some(remote) = remote {
            repository.host = match remote {
                forge::RemoteApiAuthority::Http(authority)
                | forge::RemoteApiAuthority::TransportHost(authority) => {
                    forge::ApiAuthority::new(authority)
                }
            };
        }
        let validated_root = forge::web_root_with_authority(&api_root, &repository.host);
        return Ok((repository, validated_root));
    };

    let repo_authority = match remote {
        Some(forge::RemoteApiAuthority::Http(authority)) => {
            let authority = forge::ApiAuthority::new(authority);
            if !authority.matches(&account.host) {
                return Err(GithubError::HostMismatch {
                    repo_host: authority.into_inner(),
                    account_host: account.host.clone(),
                });
            }
            // An HTTP(S) remote without an explicit port pins the scheme's
            // default port (80/443). Never let a ported account silently
            // retarget it onto another port.
            if authority.port().is_none()
                && let Some(acct_port) = forge::ApiAuthority::new(account.host.clone()).port()
            {
                let default_port = if api_root
                    .get(..7)
                    .is_some_and(|s| s.eq_ignore_ascii_case("http://"))
                {
                    "80"
                } else {
                    "443"
                };
                if acct_port != default_port {
                    return Err(GithubError::HostMismatch {
                        repo_host: authority.into_inner(),
                        account_host: account.host.clone(),
                    });
                }
            }
            authority
        }
        Some(forge::RemoteApiAuthority::TransportHost(host)) => {
            let account_authority = forge::ApiAuthority::new(account.host.clone());
            if !account_authority.matches_hostname(&host) {
                return Err(GithubError::HostMismatch {
                    repo_host: host,
                    account_host: account.host.clone(),
                });
            }
            account_authority
        }
        None => {
            if !repository.host.matches(&account.host) {
                return Err(GithubError::HostMismatch {
                    repo_host: repository.host.into_inner(),
                    account_host: account.host.clone(),
                });
            }
            forge::ApiAuthority::new(account.host.clone())
        }
    };
    let validated_root = forge::web_root_with_authority(&api_root, &repo_authority);
    repository.host = repo_authority;
    Ok((repository, validated_root))
}
