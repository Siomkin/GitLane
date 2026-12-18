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

fn list_remote_tags_with_timeout(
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
    use std::path::PathBuf;
    use std::process::Command;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(prefix: &str) -> Self {
            let mut path = std::env::temp_dir();
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            path.push(format!("{prefix}-{}-{nanos}", std::process::id()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &str {
            self.0.to_str().unwrap()
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn git(dir: &str, args: &[&str]) -> String {
        let out = Command::new("git")
            .arg("-C")
            .arg(dir)
            .args(args)
            .output()
            .expect("spawn git");
        assert!(
            out.status.success(),
            "git {args:?} failed: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    fn init_repo_with_commit(dir: &TempDir) -> String {
        git(dir.path(), &["init", "-q"]);
        git(dir.path(), &["config", "user.name", "Alice"]);
        git(dir.path(), &["config", "user.email", "alice@example.com"]);
        std::fs::write(dir.0.join("file.txt"), "hello\n").unwrap();
        git(dir.path(), &["add", "file.txt"]);
        git(dir.path(), &["commit", "-q", "-m", "initial"]);
        git(dir.path(), &["rev-parse", "HEAD"])
    }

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

    #[test]
    fn rejects_option_and_dot_remote_names() {
        let dir = TempDir::new("gitlane-remote-tags-reject");
        init_repo_with_commit(&dir);
        let opt_err =
            list_remote_tags(dir.path(), "--upload-pack=evil", &TransportCredential::None)
                .unwrap_err();
        assert!(!opt_err.is_empty());
        let dot_err = list_remote_tags(dir.path(), ".", &TransportCredential::None).unwrap_err();
        assert!(dot_err.contains("'.'"));
    }

    #[test]
    fn lists_lightweight_and_annotated_tags_and_detects_split_pushurl() {
        let bare = TempDir::new("gitlane-remote-tags-bare");
        git(bare.path(), &["init", "--bare", "-q"]);
        let bare_push = TempDir::new("gitlane-remote-tags-push");
        git(bare_push.path(), &["init", "--bare", "-q"]);

        let work = TempDir::new("gitlane-remote-tags-work");
        let commit = init_repo_with_commit(&work);
        git(work.path(), &["remote", "add", "origin", bare.path()]);
        git(work.path(), &["tag", "v1.0.0"]);
        git(work.path(), &["tag", "-a", "v2.0.0", "-m", "release"]);
        let v2_obj = git(work.path(), &["rev-parse", "refs/tags/v2.0.0"]);
        git(work.path(), &["push", "-q", "origin", "v1.0.0", "v2.0.0"]);

        let viewer = TempDir::new("gitlane-remote-tags-viewer");
        init_repo_with_commit(&viewer);
        git(viewer.path(), &["remote", "add", "origin", bare.path()]);

        let list = list_remote_tags(viewer.path(), "origin", &TransportCredential::None).unwrap();
        assert_eq!(list.remote, "origin");
        assert!(!list.truncated);
        assert!(list.push_matches_fetch);
        assert_eq!(list.tags["v1.0.0"].oid, commit);
        assert_eq!(list.tags["v1.0.0"].peeled_oid, None);
        assert_eq!(list.tags["v2.0.0"].oid, v2_obj);
        assert_eq!(
            list.tags["v2.0.0"].peeled_oid.as_deref(),
            Some(commit.as_str())
        );
        // Local refs untouched
        assert_eq!(git(viewer.path(), &["tag", "-l"]), "");

        // Configure split pushurl -> push_matches_fetch must become false.
        git(
            viewer.path(),
            &["remote", "set-url", "--push", "origin", bare_push.path()],
        );
        let split = list_remote_tags(viewer.path(), "origin", &TransportCredential::None).unwrap();
        assert!(!split.push_matches_fetch);
    }

    #[cfg(unix)]
    #[test]
    fn suppresses_askpass_helper_and_enforces_timeout() {
        use std::io::Write;
        use std::net::TcpListener;
        use std::os::unix::fs::PermissionsExt;

        let dir = TempDir::new("gitlane-remote-tags-non-interactive");
        init_repo_with_commit(&dir);

        // 1. Askpass suppression: configure core.askPass to a script that creates a marker file.
        let marker = dir.0.join("askpass-invoked");
        let askpass = dir.0.join("askpass.sh");
        std::fs::write(
            &askpass,
            format!("#!/bin/sh\ntouch '{}'\necho secret\n", marker.display()),
        )
        .unwrap();
        std::fs::set_permissions(&askpass, std::fs::Permissions::from_mode(0o755)).unwrap();
        git(
            dir.path(),
            &["config", "core.askPass", askpass.to_str().unwrap()],
        );

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let _ = stream.write_all(
                    b"HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"test\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                );
            }
        });
        git(
            dir.path(),
            &[
                "remote",
                "add",
                "auth",
                &format!("http://alice@{addr}/repo.git"),
            ],
        );
        let err = list_remote_tags(dir.path(), "auth", &TransportCredential::None).unwrap_err();
        server.join().unwrap();
        assert!(!err.is_empty());
        assert!(
            !marker.exists(),
            "core.askPass must not be invoked during non-interactive remote tag probe"
        );

        // 2. Timeout enforcement + descendant cleanup: configure a hanging custom
        // ssh command that ignores SIGTERM and spawns a SIGTERM-ignoring
        // background child holding stdout open, recording its PID so we verify
        // SIGKILL escalation terminates the entire process group promptly.
        let pid_file = dir.0.join("descendant.pid");
        let hang_ssh = dir.0.join("hang-ssh.sh");
        std::fs::write(
            &hang_ssh,
            format!(
                "#!/bin/sh\ntrap '' TERM\n(trap '' TERM; exec sleep 30) &\necho $! > '{}'\nwait\n",
                pid_file.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&hang_ssh, std::fs::Permissions::from_mode(0o755)).unwrap();
        git(
            dir.path(),
            &["config", "core.sshCommand", hang_ssh.to_str().unwrap()],
        );
        git(
            dir.path(),
            &[
                "remote",
                "add",
                "hang",
                "ssh://example.invalid/org/repo.git",
            ],
        );
        let start = std::time::Instant::now();
        let timeout_err = list_remote_tags_with_timeout(
            dir.path(),
            "hang",
            &TransportCredential::None,
            Duration::from_millis(300),
        )
        .unwrap_err();
        assert!(
            timeout_err.contains("timed out"),
            "expected timeout error, got: {timeout_err}"
        );
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "timeout should abort promptly"
        );
        let descendant_pid: i32 = std::fs::read_to_string(&pid_file)
            .expect("descendant pid file written")
            .trim()
            .parse()
            .expect("valid pid");
        // Give the kernel a brief moment to reap the signalled descendant.
        let mut alive = true;
        for _ in 0..20 {
            // SAFETY: `kill(pid, 0)` only probes process existence without
            // sending a signal or reading memory.
            if unsafe { libc::kill(descendant_pid, 0) } != 0 {
                alive = false;
                break;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        assert!(
            !alive,
            "descendant sleep process {descendant_pid} must be terminated on timeout"
        );
    }
}
