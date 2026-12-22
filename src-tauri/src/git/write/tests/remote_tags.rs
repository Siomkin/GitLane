//! Integration tests for `git::write::remotes::list_remote_tags`.

use super::super::remotes::list_remote_tags;
use super::support::{TempRepo, TransportCredential, repo_with_base_commit, rev_parse};

#[test]
fn rejects_option_and_dot_remote_names() {
    let (repo, _) = repo_with_base_commit("remote-tags-reject");
    let opt_err = list_remote_tags(
        repo.path(),
        "--upload-pack=evil",
        &TransportCredential::None,
    )
    .unwrap_err();
    assert!(!opt_err.is_empty());
    let dot_err = list_remote_tags(repo.path(), ".", &TransportCredential::None).unwrap_err();
    assert!(dot_err.contains("'.'"));
}

#[test]
fn lists_lightweight_and_annotated_tags_and_detects_split_pushurl() {
    let bare = TempRepo::new("remote-tags-bare");
    bare.git_ok(&["init", "--bare", "-q"]);
    let bare_push = TempRepo::new("remote-tags-push");
    bare_push.git_ok(&["init", "--bare", "-q"]);

    let (work, commit) = repo_with_base_commit("remote-tags-work");
    work.git_ok(&["remote", "set-url", "origin", bare.path()]);
    work.git_ok(&["tag", "v1.0.0"]);
    work.git_ok(&["tag", "-a", "v2.0.0", "-m", "release"]);
    let v2_obj = rev_parse(&work, "refs/tags/v2.0.0");
    work.git_ok(&["push", "-q", "origin", "v1.0.0", "v2.0.0"]);

    let (viewer, _) = repo_with_base_commit("remote-tags-viewer");
    viewer.git_ok(&["remote", "set-url", "origin", bare.path()]);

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
    let local_tags = viewer.git(&["tag", "-l"]);
    assert_eq!(String::from_utf8_lossy(&local_tags.stdout).trim(), "");

    // Configure split pushurl -> push_matches_fetch must become false.
    viewer.git_ok(&["remote", "set-url", "--push", "origin", bare_push.path()]);
    let split = list_remote_tags(viewer.path(), "origin", &TransportCredential::None).unwrap();
    assert!(!split.push_matches_fetch);
}

#[cfg(unix)]
#[test]
fn suppresses_askpass_helper_and_enforces_timeout() {
    use std::io::Write;
    use std::net::TcpListener;
    use std::os::unix::fs::PermissionsExt;
    use std::time::Duration;

    use super::super::remotes::list_remote_tags_with_timeout;

    let (repo, _) = repo_with_base_commit("remote-tags-non-interactive");

    // 1. Askpass suppression: configure core.askPass to a script that creates a marker file.
    let marker = repo.0.join("askpass-invoked");
    let askpass = repo.0.join("askpass.sh");
    std::fs::write(
        &askpass,
        format!("#!/bin/sh\ntouch '{}'\necho secret\n", marker.display()),
    )
    .unwrap();
    std::fs::set_permissions(&askpass, std::fs::Permissions::from_mode(0o755)).unwrap();
    repo.git_ok(&["config", "core.askPass", askpass.to_str().unwrap()]);

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let server = std::thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let _ = stream.write_all(
                b"HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"test\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            );
        }
    });
    repo.git_ok(&[
        "remote",
        "add",
        "auth",
        &format!("http://alice@{addr}/repo.git"),
    ]);
    let err = list_remote_tags(repo.path(), "auth", &TransportCredential::None).unwrap_err();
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
    let pid_file = repo.0.join("descendant.pid");
    let hang_ssh = repo.0.join("hang-ssh.sh");
    std::fs::write(
        &hang_ssh,
        format!(
            "#!/bin/sh\ntrap '' TERM\n(trap '' TERM; exec sleep 30) &\necho $! > '{}'\nwait\n",
            pid_file.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&hang_ssh, std::fs::Permissions::from_mode(0o755)).unwrap();
    repo.git_ok(&["config", "core.sshCommand", hang_ssh.to_str().unwrap()]);
    repo.git_ok(&[
        "remote",
        "add",
        "hang",
        "ssh://example.invalid/org/repo.git",
    ]);
    let start = std::time::Instant::now();
    let timeout_err = list_remote_tags_with_timeout(
        repo.path(),
        "hang",
        &TransportCredential::None,
        // Long enough for the script to start and write its pid on a loaded machine.
        Duration::from_secs(2),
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
