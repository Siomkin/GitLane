//! GitLane-owned provider transport tokens (GL-132).
//!
//! Backend orchestration over the OS keychain ([`crate::secrets`]) for provider
//! accounts GitLane authenticates itself (e.g. a GitLab/Bitbucket personal
//! access token captured in-app). This is deliberately **separate** from the git
//! credential-helper path in [`super::credentials`]:
//!
//! - here GitLane *owns* the secret — it lives in the GitLane-namespaced keychain
//!   service, and [sign-out](delete_provider_token) deletes it;
//! - the credential-helper path hands a secret to the user's own helper, where
//!   "forget saved HTTPS credential" ([`super::credentials::reject_https_credential`])
//!   removes it.
//!
//! Only non-secret [`ProviderTokenStatus`] crosses IPC. The token itself is
//! written into the keychain here and read back only in the Rust backend: by
//! the credential bridge's parent-side broker, which answers git's askpass
//! child over a nonce-guarded loopback ([`super::credential_bridge`]), and by
//! the GitLab and Bitbucket REST providers, which authenticate a pull-request
//! call with it (`forge/gitlab`, `forge/bitbucket`). It is never returned to
//! the frontend, logged, or placed in a command argument.

use serde::Serialize;

use crate::git::oauth::identity::OAUTH_LOCATOR_PREFIX;
use crate::git::types::CommandError;
use crate::secrets::{KeyringStore, SecretKey, SecretStore};

/// Non-secret status for one provider account token. Never carries the token.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderTokenStatus {
    pub provider: String,
    pub host: String,
    pub account_id: String,
    pub login: String,
    /// Whether a secret is currently stored in the keychain for this account.
    pub has_token: bool,
}

/// Store (or replace) `token` for a provider account in the OS keychain. The
/// token argument is a secret handled like [`super::credentials::approve_https_credential`]:
/// it is written straight to the keychain and never logged or echoed back.
// Same as `commands/`: `CommandError` crosses IPC once per call; boxing it
// would only add an allocation on the failure path.
#[expect(
    clippy::result_large_err,
    reason = "CommandError is the IPC error contract; boxing it would change every command signature"
)]
pub fn save_provider_token(
    provider: &str,
    host: &str,
    account_id: &str,
    login: &str,
    token: &str,
) -> Result<ProviderTokenStatus, CommandError> {
    save_provider_token_in(
        &KeyringStore::new(),
        provider,
        host,
        account_id,
        login,
        token,
    )
}

/// Delete a GitLane-owned provider token from the keychain — **provider sign-out**.
/// Idempotent (removing an absent token succeeds). Touches nothing but GitLane's
/// own keychain entry; the user's git credential-helper credentials are untouched.
pub fn delete_provider_token(provider: &str, host: &str, account_id: &str) -> Result<(), String> {
    delete_provider_token_in(&KeyringStore::new(), provider, host, account_id)
}

/// Report whether a keychain token is currently stored for a provider account,
/// without ever returning the token.
pub fn provider_token_status(
    provider: &str,
    host: &str,
    account_id: &str,
    login: &str,
) -> Result<ProviderTokenStatus, String> {
    provider_token_status_in(&KeyringStore::new(), provider, host, account_id, login)
}

/// Reject a provider that isn't a simple lowercase slug (`gitlab`,
/// `azure-devops`, …). Defence in depth against a malformed value creating an
/// orphan keychain entry — the frontend only ever sends known `ForgeAuthProvider`
/// values, but the IPC command accepts a raw string.
fn validate_provider(provider: &str) -> Result<(), String> {
    let p = provider.trim();
    let ok = !p.is_empty()
        && p.len() <= 40
        && p.starts_with(|c: char| c.is_ascii_lowercase())
        && p.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if ok {
        Ok(())
    } else {
        Err(format!("Unsupported provider '{provider}'."))
    }
}

// ---- store-injectable cores (unit-tested against MemoryStore) ----

/// Normalize and validate the keychain host authority (`host` or `host:port`,
/// lowercase, no scheme/path/whitespace).
fn normalize_token_host(host: &str) -> Result<String, String> {
    let normalized = host.trim().to_ascii_lowercase();
    if normalized.is_empty() {
        return Err("Missing host for the stored token.".into());
    }
    if normalized.contains("://")
        || normalized.contains('/')
        || normalized.contains('\\')
        || normalized
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(
            "Enter a host name (for example git.example.com:3000) without https:// or a path."
                .into(),
        );
    }
    Ok(normalized)
}

// Same as `commands/`: `CommandError` crosses IPC once per call; boxing it
// would only add an allocation on the failure path.
#[expect(
    clippy::result_large_err,
    reason = "CommandError is the IPC error contract; boxing it would change every command signature"
)]
fn save_provider_token_in(
    store: &dyn SecretStore,
    provider: &str,
    host: &str,
    account_id: &str,
    login: &str,
    token: &str,
) -> Result<ProviderTokenStatus, CommandError> {
    validate_provider(provider)?;
    let host = normalize_token_host(host)?;
    let key = SecretKey::new(provider, &host, account_id);
    // A malformed key is a validation error, not an unavailable keychain.
    key.validate().map_err(String::from)?;
    let login = login.trim();
    if login.is_empty()
        || login.starts_with(OAUTH_LOCATOR_PREFIX)
        || key.account_id.starts_with(OAUTH_LOCATOR_PREFIX)
    {
        // The `oauth:` namespace belongs to native sign-in (see
        // `oauth::identity::OAUTH_LOCATOR_PREFIX`); a pasted token must not be
        // able to land on — or later delete — a native sign-in's slot.
        return Err("Enter the account username for this token.".into());
    }
    // Trim before storing: a pasted token often carries a trailing newline, which
    // would otherwise be stored verbatim and cause confusing auth failures.
    let token = token.trim();
    if token.is_empty() {
        return Err("Enter the token to store in your keychain.".into());
    }
    // A storage failure keeps `internal`/`keychain`, so the UI can offer the
    // credential-helper fallback (e.g. Linux with no Secret Service).
    store.set(&key, token)?;
    Ok(ProviderTokenStatus {
        provider: key.provider,
        host: key.host,
        account_id: key.account_id,
        login: login.to_string(),
        has_token: true,
    })
}

fn delete_provider_token_in(
    store: &dyn SecretStore,
    provider: &str,
    host: &str,
    account_id: &str,
) -> Result<(), String> {
    let key = SecretKey::new(provider, host, account_id);
    key.validate()?;
    store.delete(&key).map_err(Into::into)
}

fn provider_token_status_in(
    store: &dyn SecretStore,
    provider: &str,
    host: &str,
    account_id: &str,
    login: &str,
) -> Result<ProviderTokenStatus, String> {
    let key = SecretKey::new(provider, host, account_id);
    let has_token = store.exists(&key)?;
    Ok(ProviderTokenStatus {
        provider: key.provider,
        host: key.host,
        account_id: key.account_id,
        login: login.trim().to_string(),
        has_token,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secrets::MemoryStore;

    /// A keychain that cannot store anything (Linux without a Secret Service).
    struct UnavailableStore;

    impl SecretStore for UnavailableStore {
        fn set(&self, _: &SecretKey, _: &str) -> Result<(), crate::secrets::SecretError> {
            Err(crate::secrets::SecretError(
                "Could not save the token to the keychain: no Secret Service".into(),
            ))
        }
        fn get(&self, _: &SecretKey) -> Result<Option<String>, crate::secrets::SecretError> {
            Ok(None)
        }
        fn delete(&self, _: &SecretKey) -> Result<(), crate::secrets::SecretError> {
            Ok(())
        }
    }

    #[test]
    fn an_unavailable_keychain_reports_the_keychain_code() {
        let error = save_provider_token_in(
            &UnavailableStore,
            "github",
            "github.com",
            "siomkin",
            "siomkin",
            "ghp_secret",
        )
        .unwrap_err();
        assert_eq!(error.code.as_deref(), Some("keychain"));
        assert!(!error.message.contains("ghp_secret"));
    }

    /// A keychain whose secrets cannot be read, as on macOS before the user
    /// allows this build: only the attribute lookup answers.
    struct UnreadableStore;

    impl SecretStore for UnreadableStore {
        fn set(&self, _: &SecretKey, _: &str) -> Result<(), crate::secrets::SecretError> {
            Ok(())
        }
        fn get(&self, _: &SecretKey) -> Result<Option<String>, crate::secrets::SecretError> {
            Err(crate::secrets::SecretError("read not allowed".into()))
        }
        fn exists(&self, _: &SecretKey) -> Result<bool, crate::secrets::SecretError> {
            Ok(true)
        }
        fn delete(&self, _: &SecretKey) -> Result<(), crate::secrets::SecretError> {
            Ok(())
        }
    }

    #[test]
    fn status_does_not_read_the_secret() {
        let status =
            provider_token_status_in(&UnreadableStore, "gitlab", "gitlab.com", "42", "alice")
                .unwrap();
        assert!(status.has_token);
    }

    #[test]
    fn save_then_status_then_delete_roundtrips() {
        let store = MemoryStore::new();

        let saved = save_provider_token_in(
            &store,
            "gitlab",
            "gitlab.com",
            "42",
            "alice",
            "glpat-secret",
        )
        .unwrap();
        assert!(saved.has_token);
        assert_eq!(saved.login, "alice");

        let status =
            provider_token_status_in(&store, "gitlab", "gitlab.com", "42", "alice").unwrap();
        assert!(status.has_token);

        delete_provider_token_in(&store, "gitlab", "gitlab.com", "42").unwrap();
        let after =
            provider_token_status_in(&store, "gitlab", "gitlab.com", "42", "alice").unwrap();
        assert!(!after.has_token);
    }

    #[test]
    fn save_validates_fields_and_rejects_blank_login_or_token() {
        let store = MemoryStore::new();
        // Blank login.
        assert!(
            save_provider_token_in(&store, "gitlab", "gitlab.com", "42", "  ", "glpat").is_err()
        );
        // Blank token.
        assert!(
            save_provider_token_in(&store, "gitlab", "gitlab.com", "42", "alice", " ").is_err()
        );
        // Invalid key (empty host).
        assert!(save_provider_token_in(&store, "gitlab", "", "42", "alice", "glpat").is_err());
        // A login or locator imitating the native sign-in namespace.
        assert_eq!(
            save_provider_token_in(
                &store,
                "gitlab",
                "gitlab.com",
                "oauth:42",
                "oauth:42",
                "glpat"
            )
            .unwrap_err()
            .message,
            "Enter the account username for this token."
        );
        assert!(
            save_provider_token_in(&store, "gitlab", "gitlab.com", "42", "oauth:42", "glpat")
                .is_err()
        );
    }

    #[test]
    fn status_never_exposes_the_token_value() {
        // The status type has no field that could carry a token; a sign-in stores
        // the secret only in the store, and status reports presence only.
        let store = MemoryStore::new();
        save_provider_token_in(&store, "bitbucket", "bitbucket.org", "1", "bob", "s3cr3t").unwrap();
        let status =
            provider_token_status_in(&store, "bitbucket", "bitbucket.org", "1", "bob").unwrap();
        let json = serde_json::to_string(&status).unwrap();
        assert!(
            !json.contains("s3cr3t"),
            "status must not carry the token: {json}"
        );
        assert!(json.contains("\"hasToken\":true"));
    }

    #[test]
    fn save_trims_a_pasted_token_before_storing() {
        let store = MemoryStore::new();
        save_provider_token_in(
            &store,
            "gitlab",
            "gitlab.com",
            "42",
            "alice",
            "  glpat-secret\n",
        )
        .unwrap();
        assert_eq!(
            store
                .get(&SecretKey::new("gitlab", "gitlab.com", "42"))
                .unwrap()
                .as_deref(),
            Some("glpat-secret"),
            "surrounding whitespace/newlines must be stripped before storing"
        );
    }

    #[test]
    fn save_rejects_a_malformed_provider() {
        let store = MemoryStore::new();
        for bad in ["", "Git Lab", "gitlab/evil", "9gag", "GITLAB"] {
            assert!(
                save_provider_token_in(&store, bad, "gitlab.com", "42", "alice", "tok").is_err(),
                "provider {bad:?} should be rejected"
            );
        }
        assert!(
            save_provider_token_in(&store, "azure-devops", "dev.azure.com", "1", "org", "tok")
                .is_ok()
        );
    }

    #[test]
    fn save_lowercases_host_and_rejects_full_urls_with_scheme_or_path() {
        let store = MemoryStore::new();
        let saved = save_provider_token_in(
            &store,
            "gitea",
            "Git.Example.COM:3000",
            "alice",
            "alice",
            "tok",
        )
        .unwrap();
        assert_eq!(saved.host, "git.example.com:3000");
        assert_eq!(
            store
                .get(&SecretKey::new("gitea", "git.example.com:3000", "alice"))
                .unwrap()
                .as_deref(),
            Some("tok")
        );

        for bad in [
            "https://git.example.com:3000",
            "http://git.lan:3000/git",
            "git.example.com/subpath",
            "git example.com",
        ] {
            assert!(
                save_provider_token_in(&store, "gitea", bad, "alice", "alice", "tok").is_err(),
                "host {bad:?} should be rejected"
            );
        }
    }
}
