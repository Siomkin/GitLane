//! Per-host OAuth client-id overrides, stored in Rust-owned app-data (GL-139).
//!
//! A public OAuth client id is not a secret, but it is deployment-specific: a
//! self-managed GitLab instance needs its own registered app, and the built-in
//! (`option_env!`) ids only cover the public hosts. This module persists
//! user-entered `{ provider → { host → client_id } }` overrides as a JSON file
//! under the app-data dir ([`crate::app_data`]), so they survive restarts
//! without any frontend-writable storage. The command layer resolves the
//! app-data dir and passes it in, so this module (like the rest of `git/`)
//! never touches Tauri.
//!
//! Because a client id is public, it is fine to store here in cleartext. It is
//! *not* stored in the OS keychain (that is reserved for the token itself).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::app_data::{read_json, write_atomically};

/// `provider → (host → client_id)`. `BTreeMap` keeps the file stable-ordered.
type Overrides = BTreeMap<String, BTreeMap<String, String>>;

fn config_path_in(dir: &Path) -> PathBuf {
    dir.join("oauth-clients.json")
}

/// Load overrides, tolerating a missing/corrupt file (returns empty) so sign-in
/// falls back to the built-in ids. [`set`] reads strictly instead.
fn load_in(dir: &Path) -> Overrides {
    read_json(&config_path_in(dir)).unwrap_or_else(|error| {
        crate::log::warn!("{error}");
        Overrides::new()
    })
}

fn persist_in(dir: &Path, overrides: &Overrides) -> Result<(), String> {
    let json = serde_json::to_string_pretty(overrides)
        .map_err(|e| format!("failed to serialize oauth clients: {e}"))?;
    write_atomically(&config_path_in(dir), &json, "oauth clients")
}

/// The override client id for `provider`/`host` stored under `dir`, if the user
/// set one.
pub fn get(dir: &Path, provider: &str, host: &str) -> Option<String> {
    let host = override_host_key(host);
    load_in(dir)
        .get(provider)?
        .get(&host)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Set (non-empty) or clear (empty) the override client id for `provider`/`host`.
/// Validates the id shape defensively — a public client id is an opaque printable
/// token with no whitespace or control characters.
pub fn set(dir: &Path, provider: &str, host: &str, client_id: &str) -> Result<(), String> {
    if super::config::provider_config(provider).is_none() {
        return Err(format!("Native OAuth is not supported for '{provider}'."));
    }
    if !super::config::is_valid_host(host) {
        return Err("Enter a valid host for the OAuth client id.".into());
    }
    let host = override_host_key(host);
    let id = client_id.trim();
    if !id.is_empty() && !is_valid_client_id(id) {
        return Err("That doesn't look like a valid OAuth client id.".into());
    }

    // Strict: saving over a file we could not read would drop its other ids.
    let mut overrides: Overrides = read_json(&config_path_in(dir))?;
    if id.is_empty() {
        if let Some(hosts) = overrides.get_mut(provider) {
            hosts.remove(&host);
            if hosts.is_empty() {
                overrides.remove(provider);
            }
        }
    } else {
        overrides
            .entry(provider.to_string())
            .or_default()
            .insert(host, id.to_string());
    }
    persist_in(dir, &overrides)
}

fn override_host_key(host: &str) -> String {
    host.trim().to_ascii_lowercase()
}

fn is_valid_client_id(id: &str) -> bool {
    id.len() <= 256 && id.chars().all(|c| !c.is_control() && !c.is_whitespace())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::PrivateTempDir;
    use std::fs;

    #[test]
    fn an_override_round_trips_and_the_host_is_normalized() {
        let dir = PrivateTempDir::new("round-trip");

        set(dir.path(), "gitlab", "  GitLab.Example.COM  ", "abc123").unwrap();

        // Host casing and padding must not create a second, unreachable entry.
        assert_eq!(
            get(dir.path(), "gitlab", "gitlab.example.com").as_deref(),
            Some("abc123")
        );
        assert_eq!(
            get(dir.path(), "gitlab", "GITLAB.EXAMPLE.COM").as_deref(),
            Some("abc123")
        );
    }

    #[test]
    fn an_empty_id_clears_the_override() {
        let dir = PrivateTempDir::new("clear");
        set(dir.path(), "gitlab", "gitlab.example.com", "abc123").unwrap();

        set(dir.path(), "gitlab", "gitlab.example.com", "").unwrap();

        assert_eq!(get(dir.path(), "gitlab", "gitlab.example.com"), None);
        // The now-empty provider map is pruned rather than left as a husk.
        let text = fs::read_to_string(config_path_in(dir.path())).unwrap();
        assert!(!text.contains("gitlab"), "{text}");
    }

    #[test]
    fn an_unknown_provider_or_host_is_refused_before_any_write() {
        let dir = PrivateTempDir::new("refused");

        assert!(set(dir.path(), "not-a-forge", "example.com", "abc").is_err());
        assert!(set(dir.path(), "gitlab", "", "abc").is_err());
        assert!(set(dir.path(), "gitlab", "has space", "abc").is_err());
        assert!(set(dir.path(), "gitlab", "example.com", "has space").is_err());

        assert!(
            !config_path_in(dir.path()).exists(),
            "a rejected set must not create the config"
        );
    }

    #[test]
    fn a_missing_or_corrupt_file_reads_as_no_overrides() {
        let dir = PrivateTempDir::new("corrupt");
        assert_eq!(get(dir.path(), "gitlab", "example.com"), None);

        fs::write(config_path_in(dir.path()), "{not json").unwrap();

        assert_eq!(get(dir.path(), "gitlab", "example.com"), None);
    }

    #[test]
    fn a_damaged_file_is_never_overwritten() {
        let dir = PrivateTempDir::new("damaged");
        let damaged = r#"{"gitlab":{"one.example.com":"id-one"}"#;
        fs::write(config_path_in(dir.path()), damaged).unwrap();

        // Saving and clearing.
        for id in ["id-two", ""] {
            let result = set(dir.path(), "gitlab", "two.example.com", id);
            let text = fs::read_to_string(config_path_in(dir.path())).unwrap();
            assert_eq!(text, damaged, "id {id:?}");
            let error = result.unwrap_err();
            assert!(error.contains("oauth-clients.json"), "{error}");
        }
    }

    #[test]
    fn overrides_for_several_hosts_and_providers_coexist() {
        let dir = PrivateTempDir::new("multi");

        set(dir.path(), "gitlab", "one.example.com", "id-one").unwrap();
        set(dir.path(), "gitlab", "two.example.com", "id-two").unwrap();
        set(dir.path(), "bitbucket", "bitbucket.org", "id-bb").unwrap();

        assert_eq!(
            get(dir.path(), "gitlab", "one.example.com").as_deref(),
            Some("id-one")
        );
        assert_eq!(
            get(dir.path(), "gitlab", "two.example.com").as_deref(),
            Some("id-two")
        );
        assert_eq!(
            get(dir.path(), "bitbucket", "bitbucket.org").as_deref(),
            Some("id-bb")
        );
    }

    #[test]
    fn validates_client_id_shape() {
        assert!(is_valid_client_id("abcDEF0123-_."));
        assert!(!is_valid_client_id("has space"));
        assert!(!is_valid_client_id("has\nnewline"));
        assert!(!is_valid_client_id(&"x".repeat(257)));
    }
}
