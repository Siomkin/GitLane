//! Hardening tests for symlinked roots, pre-launch verification, and macOS ACL stripping.

use std::os::unix::fs::PermissionsExt;
#[cfg(target_os = "macos")]
use std::path::Path;
#[cfg(target_os = "macos")]
use std::process::Command;

#[cfg(target_os = "macos")]
use super::super::super::parse_probe;
use super::super::super::{
    AGENT_INSTALL, PROBE_MARK, VERSION, install_script, launch_script, probe_failure, probe_script,
    remote_sh, script_error, upload_error,
};
use super::{fake_agent, mode, run_remote};
use crate::test_support::PrivateTempDir;

#[test]
fn symlinked_install_root_is_refused_by_probe_install_and_launch() {
    let target_root = PrivateTempDir::new("install-symlink-target");
    let target_base = target_root.path().join("server");
    let target_dir = target_base.join(VERSION);
    std::fs::create_dir_all(&target_dir).unwrap();
    let marker = target_root.path().join("ran");
    let target_agent = target_dir.join("gitlane-agent");
    std::fs::write(
        &target_agent,
        format!(
            "#!/bin/sh\ntouch \"{}\"\necho gitlane-agent {VERSION}\n",
            marker.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&target_base, std::fs::Permissions::from_mode(0o755)).unwrap();
    std::fs::set_permissions(&target_dir, std::fs::Permissions::from_mode(0o700)).unwrap();
    std::fs::set_permissions(&target_agent, std::fs::Permissions::from_mode(0o700)).unwrap();

    let home = PrivateTempDir::new("install-symlink-home");
    std::os::unix::fs::symlink(&target_base, home.path().join(".gitlane-server")).unwrap();

    let probe = run_remote(home.path(), &probe_script(), b"");
    let probe_out = String::from_utf8_lossy(&probe.stdout);
    let probe_err = String::from_utf8_lossy(&probe.stderr);
    assert!(!probe.status.success(), "probe must fail fast");
    assert!(
        !probe_out.contains(PROBE_MARK),
        "probe must fail before PROBE_MARK: {probe_out}"
    );
    let mapped_probe =
        probe_failure("devbox", &probe_out, &probe_err).expect("probe failure must map to error");
    assert_eq!(mapped_probe.code.as_deref(), Some(AGENT_INSTALL));
    assert!(
        mapped_probe.message.contains("must not be a symbolic link"),
        "{}",
        mapped_probe.message
    );
    assert_eq!(
        mode(&target_base),
        0o755,
        "probe must not chmod through a symlinked .gitlane-server"
    );

    let agent = fake_agent();
    let install = run_remote(
        home.path(),
        &remote_sh(&install_script(agent.len())),
        &agent,
    );
    assert!(
        !install.status.success(),
        "install must reject symlink base"
    );
    let mapped_install = upload_error(
        "devbox",
        &String::from_utf8_lossy(&install.stdout),
        &String::from_utf8_lossy(&install.stderr),
    );
    assert_eq!(mapped_install.code.as_deref(), Some(AGENT_INSTALL));
    assert!(
        mapped_install
            .message
            .contains("must not be a symbolic link"),
        "{}",
        mapped_install.message
    );
    assert_eq!(
        mode(&target_base),
        0o755,
        "install must not chmod through a symlinked .gitlane-server"
    );

    let launch = run_remote(home.path(), &launch_script(), b"");
    assert!(!launch.status.success(), "launch must reject symlink base");
    assert!(
        script_error(&String::from_utf8_lossy(&launch.stderr))
            .is_some_and(|why| why.contains("must not be a symbolic link")),
        "{}",
        String::from_utf8_lossy(&launch.stderr)
    );
    assert!(
        !marker.exists(),
        "neither probe nor launch may execute through a symlinked .gitlane-server"
    );
}

#[test]
fn launch_script_execs_clean_install_and_refuses_symlinked_dir_or_agent() {
    let home = PrivateTempDir::new("install-launch");
    let agent = fake_agent();
    let install = run_remote(
        home.path(),
        &remote_sh(&install_script(agent.len())),
        &agent,
    );
    assert!(
        install.status.success(),
        "{}",
        String::from_utf8_lossy(&install.stderr)
    );

    let ok = run_remote(home.path(), &launch_script(), b"");
    assert!(
        ok.status.success(),
        "{}",
        String::from_utf8_lossy(&ok.stderr)
    );
    assert!(String::from_utf8_lossy(&ok.stdout).contains(&format!("gitlane-agent {VERSION}")));

    let elsewhere = home.path().join("elsewhere");
    std::fs::create_dir_all(&elsewhere).unwrap();
    let marker = home.path().join("decoy-ran");
    let decoy = elsewhere.join("gitlane-agent");
    std::fs::write(
        &decoy,
        format!(
            "#!/bin/sh\ntouch \"{}\"\necho gitlane-agent {VERSION}\n",
            marker.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&decoy, std::fs::Permissions::from_mode(0o755)).unwrap();

    let dir = home.path().join(".gitlane-server").join(VERSION);
    let installed_agent = dir.join("gitlane-agent");
    std::fs::remove_file(&installed_agent).unwrap();
    std::os::unix::fs::symlink(&decoy, &installed_agent).unwrap();
    let sym_agent = run_remote(home.path(), &launch_script(), b"");
    assert!(!sym_agent.status.success());
    assert!(script_error(&String::from_utf8_lossy(&sym_agent.stderr)).is_some());

    std::fs::remove_dir_all(&dir).unwrap();
    std::os::unix::fs::symlink(&elsewhere, &dir).unwrap();
    let sym_dir = run_remote(home.path(), &launch_script(), b"");
    assert!(!sym_dir.status.success());
    assert!(script_error(&String::from_utf8_lossy(&sym_dir.stderr)).is_some());
    assert!(
        !marker.exists(),
        "launch must not execute a symlinked decoy"
    );
}

#[cfg(target_os = "macos")]
#[test]
fn macos_install_strips_inherited_acls() {
    fn has_macos_acl(path: &Path) -> bool {
        let out = Command::new("/bin/ls")
            .args(["-lde"])
            .arg(path)
            .output()
            .unwrap();
        assert!(out.status.success());
        String::from_utf8_lossy(&out.stdout).lines().any(|line| {
            line.strip_prefix(' ')
                .and_then(|rest| rest.split_once(": "))
                .is_some_and(|(idx, _)| !idx.is_empty() && idx.bytes().all(|b| b.is_ascii_digit()))
        })
    }

    let home = PrivateTempDir::new("install-macos-acl");
    let chmod = Command::new("/bin/chmod")
        .args([
            "+a",
            "everyone allow write,file_inherit,directory_inherit,only_inherit",
        ])
        .arg(home.path())
        .output()
        .unwrap();
    assert!(
        chmod.status.success(),
        "{}",
        String::from_utf8_lossy(&chmod.stderr)
    );

    let probe_file = home.path().join("acl-check");
    std::fs::write(&probe_file, b"x").unwrap();
    assert!(
        has_macos_acl(&probe_file),
        "fixture must inherit an ACL on macOS"
    );

    let marker = home.path().join("agent-ran");
    let agent = format!(
        "#!/bin/sh\ntouch \"{}\"\necho gitlane-agent {VERSION}\n",
        marker.display()
    )
    .into_bytes();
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
    let base = home.path().join(".gitlane-server");
    let dir = base.join(VERSION);
    let installed_agent = dir.join("gitlane-agent");
    for path in [&base, &dir, &installed_agent] {
        assert_eq!(mode(path), 0o700, "{}", path.display());
        assert!(
            !has_macos_acl(path),
            "ACL should be stripped from {}",
            path.display()
        );
    }

    let assert_clean_run = || {
        let probe = run_remote(home.path(), &probe_script(), b"");
        assert!(parse_probe(&String::from_utf8_lossy(&probe.stdout)).is_current());
        let launch = run_remote(home.path(), &launch_script(), b"");
        assert!(
            launch.status.success(),
            "{}",
            String::from_utf8_lossy(&launch.stderr)
        );
    };
    assert_clean_run();

    for (target, acl) in [
        (&installed_agent, "everyone allow write,append"),
        (&dir, "everyone allow add_file"),
    ] {
        let _ = std::fs::remove_file(&marker);
        let add = Command::new("/bin/chmod")
            .args(["+a", acl])
            .arg(target)
            .output()
            .unwrap();
        assert!(
            add.status.success(),
            "{}",
            String::from_utf8_lossy(&add.stderr)
        );
        assert!(has_macos_acl(target));

        let probe = run_remote(home.path(), &probe_script(), b"");
        assert_eq!(
            parse_probe(&String::from_utf8_lossy(&probe.stdout)).installed,
            None
        );
        let launch = run_remote(home.path(), &launch_script(), b"");
        assert!(!launch.status.success());
        assert!(
            script_error(&String::from_utf8_lossy(&launch.stderr))
                .is_some_and(|why| why.contains("ownership or ACL"))
        );
        assert!(
            !marker.exists(),
            "agent must not execute while ACL is present"
        );

        let reinstall = run_remote(
            home.path(),
            &remote_sh(&install_script(agent.len())),
            &agent,
        );
        assert!(
            reinstall.status.success(),
            "{}",
            String::from_utf8_lossy(&reinstall.stderr)
        );
        assert!(!has_macos_acl(target));
        assert_clean_run();
    }
}
