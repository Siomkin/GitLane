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
