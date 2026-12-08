use std::cell::Cell;
use std::path::Path;

use base64::Engine;

use super::*;
use crate::test_support::PrivateTempDir;

#[cfg(unix)]
mod scripts;

/// Test-only key pair made with `tauri signer generate`; only the public half
/// and two signatures are kept.
const TEST_PUBLIC_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDBEM0Y0N0RBMUU5M0MyNzMKUldSendwTWUya2MvRFdwNFAxa0szM3JIQk5TcGRMTGQyOUZRQTRKcCtwM28zUkUra2NyQ2ZZWWQK";
const PAYLOAD: &[u8] = b"gitlane agent test payload\n";
const PAYLOAD_SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSendwTWUya2MvRFFwQ25tSVJZYlBnMStTMzZnYnFZSzFaRnN0eWV3RGhLSVlEdk4zY0ttZlN6RlRESEpmb3lXZWhqVW8wTElNc0dZemZJYjdYeFhqOUZHcjR0VjJCVlFjPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzkzMzAxNDU3CWZpbGU6cGF5bG9hZC5iaW4KQ0R5REVUZEROd05wYngrS3dHQW1uQU0rMVVmeWE1WmtnNkUrMzJOU2UzMzBWcUJDV1RZTXNJclV2QXBLUkdYU01hZ3lGOXhPbEJwc0V5bmZUS1dTQ0E9PQo=";
/// `gzip` of `#!/bin/sh\necho test agent binary\n`, and its signature.
const AGENT_GZ: &str = "H4sIAAAAAAAA/1NW1E/KzNMvzuBKTc7IVyhJLS5RSExPzStRAAonFlVyAQCAr8s6IQAAAA==";
const AGENT_GZ_SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSendwTWUya2MvRFk2dlU0Q1FFTWorSm5wQUFIQjMxQ2dKWVFGSHFEV291VVA4Nm9wS2doWTJqNkhiYlBXcUJyNUJraGtjeEhCVGVaUWd4SXF3VmJhblB3dzFWdDRLeGdnPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzkzMzAxNTQ2CWZpbGU6YWdlbnQuZ3oKNjBWSGsxMGUzNFhPRnVQS2ZOTmNVYVl5bWtMSElMYW5xdDhsVkZBWUlqT3dacG5hMThsZ2dTcVJvZjNsY3RLNnVrU0VVc2EvVXcvM29PdFlzRVpYQmc9PQo=";

fn agent_gz() -> Vec<u8> {
    base64::engine::general_purpose::STANDARD
        .decode(AGENT_GZ)
        .unwrap()
}

#[test]
fn linux_and_macos_x86_64_and_arm64_are_supported() {
    assert_eq!(target_for("Linux x86_64").unwrap(), "linux-x86_64");
    assert_eq!(target_for("Linux amd64").unwrap(), "linux-x86_64");
    assert_eq!(target_for("Linux aarch64").unwrap(), "linux-arm64");
    assert_eq!(target_for("Linux arm64").unwrap(), "linux-arm64");
    assert_eq!(target_for("Darwin arm64").unwrap(), "darwin-arm64");
    assert_eq!(target_for("Darwin aarch64").unwrap(), "darwin-arm64");
    assert_eq!(target_for("Darwin x86_64").unwrap(), "darwin-x86_64");
    assert_eq!(target_for("Darwin amd64").unwrap(), "darwin-x86_64");
    assert_eq!(target_for("  Darwin   arm64  ").unwrap(), "darwin-arm64");
    for other in [
        "FreeBSD amd64",
        "Linux armv7l",
        "Darwin i386",
        "Darwin arm64 extra",
        "",
        "   ",
    ] {
        let err = target_for(other).unwrap_err();
        assert_eq!(err.code.as_deref(), Some(UNSUPPORTED_PLATFORM));
        assert!(
            err.message.contains("Linux and macOS"),
            "unexpected error copy for {other:?}: {}",
            err.message
        );
        let expected = if other.trim().is_empty() {
            "unknown"
        } else {
            other.trim()
        };
        assert!(
            err.message.contains(expected),
            "expected {expected:?} in {}",
            err.message
        );
    }
}

#[test]
fn the_probe_reads_platform_and_installed_version() {
    let current = parse_probe(&format!("Linux x86_64\ngitlane-agent {VERSION}\n"));
    assert_eq!(current.platform, "Linux x86_64");
    assert!(current.is_current());
    assert!(!parse_probe("Linux x86_64\ngitlane-agent 0.0.1\n").is_current());
    assert!(!parse_probe("Linux x86_64\n").is_current());
    // A login shell's banner before the mark is not the platform.
    let noisy = parse_probe(&format!(
        "Welcome to devbox\n--gitlane-probe--\nLinux aarch64\ngitlane-agent {VERSION}\n"
    ));
    assert_eq!(noisy.platform, "Linux aarch64");
    assert!(noisy.is_current());
}

#[test]
fn signatures_verify_only_for_the_signed_bytes_and_key() {
    verify(PAYLOAD, PAYLOAD_SIG, TEST_PUBLIC_KEY).unwrap();
    assert!(verify(b"tampered\n", PAYLOAD_SIG, TEST_PUBLIC_KEY).is_err());
    let release_key = release_public_key().unwrap();
    assert!(
        verify(PAYLOAD, PAYLOAD_SIG, &release_key).is_err(),
        "test key is not the release key"
    );
    assert!(verify(PAYLOAD, "not base64", TEST_PUBLIC_KEY).is_err());
}

#[test]
fn a_download_is_verified_unpacked_and_cached() {
    let cache = PrivateTempDir::new("install-cache");
    let fetches = Cell::new(0);
    let fetch = |url: &str, _: &dyn Fn(u8)| {
        fetches.set(fetches.get() + 1);
        assert!(
            url.contains(&format!("/v{VERSION}/gitlane-agent-linux-x86_64.gz")),
            "{url}"
        );
        Ok(if is_sig_url(url) {
            AGENT_GZ_SIG.as_bytes().to_vec()
        } else {
            agent_gz()
        })
    };
    let binary = agent_binary(
        "linux-x86_64",
        cache.path(),
        None,
        TEST_PUBLIC_KEY,
        &fetch,
        &|_| {},
    )
    .unwrap();
    assert_eq!(binary, b"#!/bin/sh\necho test agent binary\n");
    assert_eq!(fetches.get(), 2);
    let kept = cache.path().join(VERSION);
    assert_eq!(
        std::fs::read(kept.join("gitlane-agent-linux-x86_64.gz")).unwrap(),
        agent_gz()
    );
    assert!(kept.join("gitlane-agent-linux-x86_64.gz.sig").exists());

    let no_network =
        |_: &str, _: &dyn Fn(u8)| -> Result<Vec<u8>, String> { panic!("cache should be used") };
    let again = agent_binary(
        "linux-x86_64",
        cache.path(),
        None,
        TEST_PUBLIC_KEY,
        &no_network,
        &|_| {},
    )
    .unwrap();
    assert_eq!(again, binary);
}

#[test]
fn a_tampered_download_is_refused_and_not_cached() {
    let cache = PrivateTempDir::new("install-tampered");
    let fetch = |url: &str, _: &dyn Fn(u8)| {
        Ok(if is_sig_url(url) {
            AGENT_GZ_SIG.as_bytes().to_vec()
        } else {
            let mut gz = agent_gz();
            *gz.last_mut().unwrap() ^= 1;
            gz
        })
    };
    let err = agent_binary(
        "linux-x86_64",
        cache.path(),
        None,
        TEST_PUBLIC_KEY,
        &fetch,
        &|_| {},
    )
    .unwrap_err();
    assert_eq!(err.code.as_deref(), Some(AGENT_INSTALL));
    assert!(err.message.contains("signature"), "{}", err.message);
    assert!(
        std::fs::read_dir(cache.path()).unwrap().next().is_none(),
        "nothing cached"
    );
}

#[expect(
    clippy::case_sensitive_file_extension_comparisons,
    reason = "the fake server matches the exact URL install builds, which is lowercase"
)]
fn is_sig_url(url: &str) -> bool {
    url.ends_with(".sig")
}

fn signed_fetch(fetches: &Cell<u32>) -> impl Fn(&str, &dyn Fn(u8)) -> Result<Vec<u8>, String> + '_ {
    move |url: &str, _: &dyn Fn(u8)| {
        fetches.set(fetches.get() + 1);
        Ok(if is_sig_url(url) {
            AGENT_GZ_SIG.as_bytes().to_vec()
        } else {
            agent_gz()
        })
    }
}

fn get_agent(cache: &Path, fetch: Fetch<'_>) -> Vec<u8> {
    agent_binary("linux-x86_64", cache, None, TEST_PUBLIC_KEY, fetch, &|_| {}).unwrap()
}

#[test]
fn a_changed_or_incomplete_cache_is_downloaded_again() {
    let signed = b"#!/bin/sh\necho test agent binary\n".to_vec();
    let cache = PrivateTempDir::new("install-changed");
    let kept = cache.path().join(VERSION);
    let fetches = Cell::new(0);
    get_agent(cache.path(), &signed_fetch(&fetches));

    std::fs::write(kept.join("gitlane-agent-linux-x86_64.gz"), b"planted").unwrap();
    assert_eq!(get_agent(cache.path(), &signed_fetch(&fetches)), signed);
    assert_eq!(fetches.get(), 4, "a changed archive is fetched again");
    assert_eq!(
        std::fs::read(kept.join("gitlane-agent-linux-x86_64.gz")).unwrap(),
        agent_gz(),
        "and overwritten"
    );

    std::fs::remove_file(kept.join("gitlane-agent-linux-x86_64.gz.sig")).unwrap();
    assert_eq!(get_agent(cache.path(), &signed_fetch(&fetches)), signed);
    assert_eq!(fetches.get(), 6, "a missing signature is fetched again");
}

#[test]
fn an_old_unpacked_cache_file_is_never_used() {
    let cache = PrivateTempDir::new("install-old-cache");
    let kept = cache.path().join(VERSION);
    std::fs::create_dir_all(&kept).unwrap();
    std::fs::write(kept.join("gitlane-agent-linux-x86_64"), b"planted").unwrap();
    let fetches = Cell::new(0);
    let binary = get_agent(cache.path(), &signed_fetch(&fetches));
    assert_eq!(binary, b"#!/bin/sh\necho test agent binary\n");
    assert_eq!(fetches.get(), 2);
}

#[test]
fn the_install_scripts_own_errors_are_install_errors() {
    let own = upload_error(
        "devbox",
        "",
        "Welcome\ngitlane-install: /home/u/.gitlane-server/1.0 belongs to another account; remove it on the server\n",
    );
    assert_eq!(own.code.as_deref(), Some(AGENT_INSTALL));
    assert!(
        own.message
            .ends_with("devbox: /home/u/.gitlane-server/1.0 belongs to another account; remove it on the server"),
        "{}",
        own.message
    );
    let ssh = upload_error(
        "devbox",
        "",
        "ssh: connect to host devbox port 22: Connection refused",
    );
    assert_ne!(ssh.code.as_deref(), Some(AGENT_INSTALL));

    // Once the script has started, its failure is never read as ssh's, even
    // when the text ("Permission denied") looks like a sign-in problem.
    let exec = upload_error(
        "devbox",
        "",
        "gitlane-install-started\nsh: 1: gitlane-agent: Permission denied\n",
    );
    assert_eq!(exec.code.as_deref(), Some(AGENT_INSTALL));
    assert!(
        exec.message.ends_with("gitlane-agent: Permission denied"),
        "{}",
        exec.message
    );

    // The script finished but the agent it installed is another version.
    let wrong = upload_error(
        "devbox",
        "gitlane-agent 0.0.9\n",
        "gitlane-install-started\n",
    );
    assert_eq!(wrong.code.as_deref(), Some(AGENT_INSTALL));
    assert!(
        wrong.message.contains("answered \"gitlane-agent 0.0.9\""),
        "{}",
        wrong.message
    );
}

#[test]
fn probe_script_errors_fail_fast_as_install_errors() {
    let base_err = probe_failure(
        "devbox",
        "Welcome to devbox\n",
        "gitlane-install: /home/u/.gitlane-server must not be a symbolic link; remove it on the server\n",
    )
    .expect("SCRIPT_ERROR must fail probe fast even after a login banner");
    assert_eq!(base_err.code.as_deref(), Some(AGENT_INSTALL));
    assert!(
        base_err.message.ends_with(
            "devbox: /home/u/.gitlane-server must not be a symbolic link; remove it on the server"
        ),
        "{}",
        base_err.message
    );

    let ssh = probe_failure(
        "devbox",
        "",
        "ssh: connect to host devbox port 22: Connection refused",
    )
    .expect("empty stdout without SCRIPT_ERROR classifies as ssh error");
    assert_ne!(ssh.code.as_deref(), Some(AGENT_INSTALL));

    assert!(
        probe_failure("devbox", "--gitlane-probe--\nLinux x86_64\n", "").is_none(),
        "non-empty probe output without SCRIPT_ERROR is still parsed"
    );
}

#[test]
fn the_override_path_skips_download_and_verification() {
    let dir = PrivateTempDir::new("install-override");
    let local = dir.path().join("gitlane-agent");
    std::fs::write(&local, b"local build").unwrap();
    let no_network = |_: &str, _: &dyn Fn(u8)| -> Result<Vec<u8>, String> { panic!("no download") };
    let bytes = agent_binary(
        "linux-x86_64",
        dir.path(),
        Some(local),
        "unused",
        &no_network,
        &|_| {},
    )
    .unwrap();
    assert_eq!(bytes, b"local build");
}
