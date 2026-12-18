//! On-demand remote tag inspection (`git ls-remote --tags --quiet <remote>`).
//!
//! Runs strictly read-only and non-interactively with a bounded timeout,
//! parsing stdout line-by-line so stderr banners or notices never corrupt the
//! tag table.

use std::collections::BTreeMap;
use std::time::Duration;

use super::super::cli::run_git_stdout;
use super::super::operands::ensure_operand;
use super::config::effective_push_endpoints;
use super::transport::{REMOTE_TAG_PROBE_TIMEOUT, run_transport_stdout_non_interactive};
use crate::git::transport_auth::TransportCredential;
use crate::git::types::{RemoteTagEntry, RemoteTagList};

/// Upper bound on unique tag names returned across IPC.
pub const MAX_REMOTE_TAGS: usize = 5_000;

/// List tags advertised by `remote`'s fetch endpoint without altering local refs.
pub fn list_remote_tags(
    repo: &str,
    remote: &str,
    cred: &TransportCredential,
) -> Result<RemoteTagList, String> {
    list_remote_tags_with_timeout(repo, remote, cred, REMOTE_TAG_PROBE_TIMEOUT)
}

pub(in crate::git::write) fn list_remote_tags_with_timeout(
    repo: &str,
    remote: &str,
    cred: &TransportCredential,
    timeout: Duration,
) -> Result<RemoteTagList, String> {
    validate_remote_name(remote)?;
    let stdout = run_transport_stdout_non_interactive(
        repo,
        cred,
        &["ls-remote", "--tags", "--quiet", remote],
        timeout,
    )?;
    let (tags, truncated) = parse_ls_remote_tags(&stdout, MAX_REMOTE_TAGS);
    let push_matches_fetch = remote_push_matches_fetch(repo, remote);
    Ok(RemoteTagList {
        remote: remote.to_string(),
        tags,
        truncated,
        push_matches_fetch,
    })
}

fn validate_remote_name(remote: &str) -> Result<(), String> {
    ensure_operand(remote)?;
    if remote == "." {
        return Err("Remote '.' is not valid for listing remote tags.".to_string());
    }
    Ok(())
}

fn remote_push_matches_fetch(repo: &str, remote: &str) -> bool {
    let Ok(fetch_raw) = run_git_stdout(repo, &["remote", "get-url", remote]) else {
        return false;
    };
    let fetch_url = fetch_raw.trim();
    if fetch_url.is_empty() {
        return false;
    }
    match effective_push_endpoints(repo, remote) {
        Ok(endpoints) => endpoints.len() == 1 && endpoints[0] == fetch_url,
        Err(_) => false,
    }
}

fn parse_ls_remote_tags(stdout: &str, max_tags: usize) -> (BTreeMap<String, RemoteTagEntry>, bool) {
    let mut tags: BTreeMap<String, RemoteTagEntry> = BTreeMap::new();
    let mut truncated = false;

    for raw_line in stdout.lines() {
        let line = raw_line.trim_end_matches('\r');
        let Some((oid, ref_name)) = line.split_once('\t') else {
            continue;
        };
        if !is_hex_oid(oid) {
            continue;
        }
        let Some(rest) = ref_name.strip_prefix("refs/tags/") else {
            continue;
        };
        if rest.is_empty() {
            continue;
        }

        if let Some(name) = rest.strip_suffix("^{}") {
            if name.is_empty() {
                continue;
            }
            if let Some(entry) = tags.get_mut(name) {
                entry.peeled_oid = Some(oid.to_string());
            } else if tags.len() < max_tags {
                tags.insert(
                    name.to_string(),
                    RemoteTagEntry {
                        oid: oid.to_string(),
                        peeled_oid: Some(oid.to_string()),
                    },
                );
            } else {
                truncated = true;
            }
        } else if let Some(entry) = tags.get_mut(rest) {
            entry.oid = oid.to_string();
        } else if tags.len() < max_tags {
            tags.insert(
                rest.to_string(),
                RemoteTagEntry {
                    oid: oid.to_string(),
                    peeled_oid: None,
                },
            );
        } else {
            truncated = true;
        }
    }

    (tags, truncated)
}

fn is_hex_oid(oid: &str) -> bool {
    (oid.len() == 40 || oid.len() == 64) && oid.bytes().all(|byte| byte.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_lightweight_annotated_and_ignores_banners() {
        let a = "a".repeat(40);
        let t = "b".repeat(40);
        let b = "c".repeat(40);
        let out = format!(
            "Warning: Permanently added host\n\
             {a}\trefs/tags/v1.0.0\n\
             {t}\trefs/tags/v2.0.0\n\
             {b}\trefs/tags/v2.0.0^{{}}\n\
             {a}\trefs/heads/main\n\
             not-a-sha\trefs/tags/bad\n"
        );
        let (tags, truncated) = parse_ls_remote_tags(&out, 10);
        assert!(!truncated);
        assert_eq!(tags.len(), 2);
        assert_eq!(
            tags["v1.0.0"],
            RemoteTagEntry {
                oid: a,
                peeled_oid: None
            }
        );
        assert_eq!(
            tags["v2.0.0"],
            RemoteTagEntry {
                oid: t,
                peeled_oid: Some(b)
            }
        );
    }

    #[test]
    fn caps_at_max_tags_and_marks_truncated() {
        let oid = "1".repeat(40);
        let peeled = "2".repeat(40);
        let out = format!(
            "{oid}\trefs/tags/v1\n\
             {peeled}\trefs/tags/v1^{{}}\n\
             {oid}\trefs/tags/v2\n\
             {oid}\trefs/tags/v3\n"
        );
        let (tags, truncated) = parse_ls_remote_tags(&out, 2);
        assert!(truncated);
        assert_eq!(tags.len(), 2);
        assert_eq!(tags["v1"].peeled_oid.as_deref(), Some(peeled.as_str()));
        assert!(!tags.contains_key("v3"));
    }
}
