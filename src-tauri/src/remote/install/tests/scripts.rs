//! The probe and install scripts, run under a local `sh` the way a server's
//! login shell would run them.

use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

use super::super::*;
use crate::test_support::PrivateTempDir;

mod hardening;

/// Run a remote command string the way the user's login shell would, with
/// `home` as `$HOME`.
fn run_remote(home: &Path, command: &str, stdin: &[u8]) -> std::process::Output {
    let mut child = Command::new("sh")
        .arg("-c")
        .arg(command)
        .env("HOME", home)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    if let Err(err) = child.stdin.take().unwrap().write_all(stdin)
        && err.kind() != std::io::ErrorKind::BrokenPipe
    {
        panic!("writing remote stdin failed: {err}");
    }
    child.wait_with_output().unwrap()
}

fn fake_agent() -> Vec<u8> {
    format!("#!/bin/sh\necho gitlane-agent {VERSION}\n").into_bytes()
}

#[test]
fn the_install_script_installs_checks_and_prunes() {
    let home = PrivateTempDir::new("install-home");
    let base = home.path().join(".gitlane-server");
    for (old, stamp) in [("0.0.1", "202001010000"), ("0.0.2", "202101010000")] {
        std::fs::create_dir_all(base.join(old)).unwrap();
        Command::new("touch")
            .args(["-t", stamp])
            .arg(base.join(old))
            .status()
            .unwrap();
    }
    let agent = fake_agent();
    let out = run_remote(
        home.path(),
        &remote_sh(&install_script(agent.len())),
        &agent,
    );
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert!(String::from_utf8_lossy(&out.stdout).contains(&format!("gitlane-agent {VERSION}")));
    assert!(base.join(VERSION).join("gitlane-agent").exists());
    assert!(!base.join(VERSION).join(".gitlane-agent.partial").exists());
    assert!(
        base.join("0.0.2").exists(),
        "the newest previous version is kept"
    );
    assert!(!base.join("0.0.1").exists(), "older versions are pruned");

    let probe = run_remote(home.path(), &probe_script(), b"");
    let found = parse_probe(&String::from_utf8_lossy(&probe.stdout));
    assert!(found.is_current(), "{found:?}");
}

fn run_install_with_fake_ps(home: &Path, fake_ps_script: &str) -> std::process::Output {
    use std::os::unix::fs::PermissionsExt;
    let fake_bin = home.join("fake-bin");
    std::fs::create_dir_all(&fake_bin).unwrap();
    let fake_ps = fake_bin.join("ps");
    std::fs::write(&fake_ps, fake_ps_script).unwrap();
    std::fs::set_permissions(&fake_ps, std::fs::Permissions::from_mode(0o755)).unwrap();

    let path = format!(
        "{}:{}",
        fake_bin.display(),
        std::env::var("PATH").unwrap_or_default()
    );
    let agent = fake_agent();
    let mut child = Command::new("sh")
        .arg("-c")
        .arg(remote_sh(&install_script(agent.len())))
        .env("HOME", home)
        .env("PATH", path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(&agent).unwrap();
    child.wait_with_output().unwrap()
}

#[test]
fn a_running_older_agent_is_not_pruned_via_ps_when_proc_is_absent() {
    if Path::new("/proc").is_dir() {
        return;
    }
    let home = PrivateTempDir::new("install-ps-prune");
    let base = home.path().join(".gitlane-server");
    for (old, stamp) in [
        ("0.0.1", "202001010000"),
        ("0.0.2", "202006010000"),
        ("0.0.3", "202101010000"),
    ] {
        std::fs::create_dir_all(base.join(old)).unwrap();
        Command::new("touch")
            .args(["-t", stamp])
            .arg(base.join(old))
            .status()
            .unwrap();
    }
    let calls = home.path().join("ps-calls");
    let out = run_install_with_fake_ps(
        home.path(),
        &format!(
            "#!/bin/sh\n\
             printf 'call\\n' >> \"{1}\"\n\
             if [ \"$1\" != \"-ww\" ] || [ \"$2\" != \"-x\" ] || [ \"$3\" != \"-u\" ] || [ \"$4\" != \"$(id -u)\" ] || [ \"$5\" != \"-o\" ] || [ \"$6\" != \"args=\" ]; then\n\
               exit 2\n\
             fi\n\
             printf '%s\\n' \"{0}/0.0.1/gitlane-agent\"\n\
             printf '%s\\n' \"{0}/0.0.2/gitlane-agent --version\"\n\
             printf '%s\\n' \"sh -c {0}/0.0.2/gitlane-agent\"\n",
            base.display(),
            calls.display()
        ),
    );
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert_eq!(
        std::fs::read_to_string(&calls).unwrap().lines().count(),
        1,
        "ps should be collected once per install, not per old directory"
    );
    assert!(base.join("0.0.3").exists(), "newest previous version kept");
    assert!(
        base.join("0.0.1").exists(),
        "running older agent reported by ps must not be pruned"
    );
    assert!(
        !base.join("0.0.2").exists(),
        "non-exact ps args match must still be pruned"
    );
}

#[test]
fn a_failed_ps_scan_skips_pruning_when_proc_is_absent() {
    if Path::new("/proc").is_dir() {
        return;
    }
    let home = PrivateTempDir::new("install-ps-fail");
    let base = home.path().join(".gitlane-server");
    for (old, stamp) in [
        ("0.0.1", "202001010000"),
        ("0.0.2", "202006010000"),
        ("0.0.3", "202101010000"),
    ] {
        std::fs::create_dir_all(base.join(old)).unwrap();
        Command::new("touch")
            .args(["-t", stamp])
            .arg(base.join(old))
            .status()
            .unwrap();
    }
    let out = run_install_with_fake_ps(
        home.path(),
        "#!/bin/sh\nprintf 'partial output\\n'\nexit 1\n",
    );
    assert!(
        out.status.success(),
        "install must still succeed when ps fails: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert!(
        base.join(VERSION).join("gitlane-agent").exists(),
        "new agent should be installed"
    );
    for old in ["0.0.1", "0.0.2", "0.0.3"] {
        assert!(
            base.join(old).exists(),
            "old directory {old} must not be pruned when ps fails"
        );
    }
}

#[test]
fn a_truncated_upload_installs_nothing() {
    let home = PrivateTempDir::new("install-truncated");
    let agent = fake_agent();
    let out = run_remote(
        home.path(),
        &remote_sh(&install_script(agent.len() + 10)),
        &agent,
    );
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains(&format!("{SCRIPT_ERROR}upload truncated"))
    );
    let dir = home.path().join(".gitlane-server").join(VERSION);
    assert!(!dir.join("gitlane-agent").exists());
    assert!(!dir.join(".gitlane-agent.partial").exists());
}

fn mode(path: &Path) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path).unwrap().permissions().mode() & 0o777
}

#[test]
fn the_install_is_private_under_a_group_writable_umask() {
    let home = PrivateTempDir::new("install-umask");
    let agent = fake_agent();
    let script = format!("umask 002; {}", remote_sh(&install_script(agent.len())));
    let out = run_remote(home.path(), &script, &agent);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let base = home.path().join(".gitlane-server");
    assert_eq!(mode(&base), 0o700);
    assert_eq!(mode(&base.join(VERSION)), 0o700);
    assert_eq!(mode(&base.join(VERSION).join("gitlane-agent")), 0o700);
}

#[test]
fn the_install_tightens_the_directory_and_ignores_a_planted_partial() {
    use std::os::unix::fs::PermissionsExt;
    let home = PrivateTempDir::new("install-planted");
    let dir = home.path().join(".gitlane-server").join(VERSION);
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o775)).unwrap();
    let outside = home.path().join("outside");
    std::fs::write(&outside, b"untouched").unwrap();
    std::os::unix::fs::symlink(&outside, dir.join(".gitlane-agent.partial")).unwrap();
    let agent = fake_agent();
    let out = run_remote(
        home.path(),
        &remote_sh(&install_script(agent.len())),
        &agent,
    );
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert_eq!(mode(&dir), 0o700);
    assert_eq!(std::fs::read(dir.join("gitlane-agent")).unwrap(), agent);
    assert_eq!(std::fs::read(&outside).unwrap(), b"untouched");
}

#[test]
fn the_probe_tightens_an_old_install_and_works_without_one() {
    use std::os::unix::fs::PermissionsExt;
    let empty = PrivateTempDir::new("install-probe-empty");
    let out = run_remote(empty.path(), &probe_script(), b"");
    let found = parse_probe(&String::from_utf8_lossy(&out.stdout));
    let uname = Command::new("uname").arg("-sm").output().unwrap();
    assert_eq!(
        found.platform,
        String::from_utf8_lossy(&uname.stdout).trim()
    );
    assert_eq!(found.installed, None);

    let home = PrivateTempDir::new("install-probe-old");
    let base = home.path().join(".gitlane-server");
    std::fs::create_dir_all(&base).unwrap();
    std::fs::set_permissions(&base, std::fs::Permissions::from_mode(0o775)).unwrap();
    run_remote(home.path(), &probe_script(), b"");
    assert_eq!(mode(&base), 0o700);
}

/// `-O` follows links: a link planted where the agent or its directory
/// belongs, pointing at something else the user owns, must not be run or
/// installed through.
#[test]
fn planted_links_are_neither_run_nor_installed_through() {
    use std::os::unix::fs::PermissionsExt;
    let home = PrivateTempDir::new("install-links");
    let base = home.path().join(".gitlane-server");
    let elsewhere = home.path().join("elsewhere");
    std::fs::create_dir_all(&base).unwrap();
    std::fs::create_dir_all(&elsewhere).unwrap();
    let decoy = elsewhere.join("gitlane-agent");
    std::fs::write(&decoy, fake_agent()).unwrap();
    std::fs::set_permissions(&decoy, std::fs::Permissions::from_mode(0o755)).unwrap();
    let dir = base.join(VERSION);

    // The version directory itself is a link to another of the user's folders.
    std::os::unix::fs::symlink(&elsewhere, &dir).unwrap();
    let probe = run_remote(home.path(), &probe_script(), b"");
    let found = parse_probe(&String::from_utf8_lossy(&probe.stdout));
    assert_eq!(found.installed, None, "a linked directory is not run from");

    let agent = b"#!/bin/sh\necho gitlane-agent real\n".to_vec();
    let script = remote_sh(&install_script(agent.len()));
    let out = run_remote(home.path(), &script, &agent);
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert!(
        !dir.is_symlink(),
        "the link is replaced by a real directory"
    );
    assert_eq!(std::fs::read(&decoy).unwrap(), fake_agent(), "untouched");

    // The agent file is a link to another of the user's executables.
    std::fs::remove_file(dir.join("gitlane-agent")).unwrap();
    std::os::unix::fs::symlink(&decoy, dir.join("gitlane-agent")).unwrap();
    let probe = run_remote(home.path(), &probe_script(), b"");
    let found = parse_probe(&String::from_utf8_lossy(&probe.stdout));
    assert_eq!(found.installed, None, "a linked agent is not run");
}

/// An uploaded agent that cannot be executed (a `noexec` home, another
/// architecture) is an install error with the shell's own words, not an ssh one.
#[test]
fn an_agent_that_cannot_run_is_an_install_error() {
    let home = PrivateTempDir::new("install-cannot-run");
    let agent = b"#!/nonexistent/interpreter\n".to_vec();
    let out = run_remote(
        home.path(),
        &remote_sh(&install_script(agent.len())),
        &agent,
    );
    assert!(!out.status.success());
    let error = upload_error(
        "devbox",
        &String::from_utf8_lossy(&out.stdout),
        &String::from_utf8_lossy(&out.stderr),
    );
    assert_eq!(error.code.as_deref(), Some(AGENT_INSTALL));
    assert!(error.message.contains("gitlane-agent"), "{}", error.message);
    assert!(!error.message.contains(SCRIPT_RAN), "{}", error.message);
}
