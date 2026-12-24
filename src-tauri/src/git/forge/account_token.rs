//! The GitLane-owned keychain token for a bound forge account.

use super::domain::GithubError;
use crate::git::types::GithubAccountRef;
use crate::secrets::{KeyringStore, SecretKey, SecretStore};

/// The token saved for `account` under the `provider` family key, or `None`
/// when the keychain has none (signed out, or the entry was removed outside
/// GitLane). Each provider decides what a missing token means.
pub(super) fn account_token(
    provider: &str,
    account: &GithubAccountRef,
) -> Result<Option<String>, GithubError> {
    token_in(&KeyringStore::new(), provider, account)
}

fn token_in(
    store: &dyn SecretStore,
    provider: &str,
    account: &GithubAccountRef,
) -> Result<Option<String>, GithubError> {
    let key = SecretKey::new(provider, &account.host, &account.account_id);
    store
        .get(&key)
        .map_err(|error| GithubError::CommandFailed(error.into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secrets::MemoryStore;

    fn account(account_id: &str) -> GithubAccountRef {
        GithubAccountRef {
            provider: "token".into(),
            host: "git.example.com".into(),
            account_id: account_id.into(),
            login: "alice".into(),
        }
    }

    #[test]
    fn a_token_is_read_only_for_its_own_provider_and_account() {
        let store = MemoryStore::new();
        let key = SecretKey::new("gitlab", "git.example.com", "42");
        store.set(&key, "dummy-token").unwrap();

        let token = |provider, id| token_in(&store, provider, &account(id)).unwrap();
        assert_eq!(token("gitlab", "42").as_deref(), Some("dummy-token"));
        assert_eq!(token("gitea", "42"), None);
        assert_eq!(token("gitlab", "43"), None);
    }

    #[test]
    fn a_keychain_error_is_reported_not_treated_as_signed_out() {
        let error = token_in(&MemoryStore::new(), "gitlab", &account("")).unwrap_err();
        assert!(matches!(error, GithubError::CommandFailed(_)));
        assert!(error.to_ipc_string().contains("Missing account id"));
    }
}
