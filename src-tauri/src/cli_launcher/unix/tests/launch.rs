use std::fs;
use std::os::unix::fs::PermissionsExt;

use super::super::{UnixEnv, install_in, status_in};
use crate::cli_launcher::CliLauncherState;
use crate::cli_launcher::shim::LauncherProfile;
use crate::test_support::PrivateTempDir;

#[test]
fn launcher_from_an_earlier_version_is_usable_but_needs_an_update() {
    let tmp = PrivateTempDir::new("outdated");
    let root = tmp.path().to_path_buf();
    let env = UnixEnv {
        profile: LauncherProfile::Release,
        target_exe: root.join("GitLane"),
        home: Some(root.clone()),
        candidate_dirs: vec![root.join("bin")],
        fallback_dir: root.join("bin"),
        path_env: "/usr/bin".to_owned(),
    };
    let installed = install_in(&env).expect("install launcher");
    let current = fs::read_to_string(&installed.path).expect("read launcher");
    fs::write(&installed.path, current.replace("set -m", "")).expect("age launcher");

    let status = status_in(&env);
    assert_eq!(status.state, CliLauncherState::NeedsUpdate);
    assert!(status.usable, "it still starts this GitLane");
    assert!(status.can_refresh(), "startup may rewrite it");

    let moved = status_in(&UnixEnv {
        target_exe: root.join("Other GitLane"),
        ..env
    });
    assert_eq!(moved.state, CliLauncherState::NeedsUpdate);
    assert!(
        !moved.can_refresh(),
        "a launcher for another copy of GitLane is the user's to repoint"
    );
}

#[test]
fn app_survives_its_callers_group_being_stopped_as_the_command_returns() {
    use std::os::unix::process::CommandExt;
    use std::process::Command;
    use std::time::Duration;

    let tmp = PrivateTempDir::new("detach");
    let root = tmp.path().to_path_buf();
    let app = root.join("GitLane");
    // Reports success only after it had time to receive the signal.
    fs::write(&app, "#!/bin/sh\nsleep 1\necho \"$1\" > \"$0.alive\"\n").expect("write app");
    fs::set_permissions(&app, fs::Permissions::from_mode(0o755)).expect("chmod app");
    let env = UnixEnv {
        profile: LauncherProfile::Release,
        target_exe: app,
        home: Some(root.clone()),
        candidate_dirs: vec![root.join("bin")],
        fallback_dir: root.join("bin"),
        path_env: "/usr/bin".to_owned(),
    };
    let launcher = install_in(&env).expect("install launcher").path;

    // The caller stops its own group the moment the launcher returns.
    let _ = Command::new("/bin/sh")
        .args(["-c", "\"$0\" 'a b'; kill -TERM 0", &launcher])
        .process_group(0)
        .status()
        .expect("run launcher");

    let alive = root.join("GitLane.alive");
    for _ in 0..100 {
        if fs::read_to_string(&alive).is_ok_and(|text| text == "a b\n") {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    panic!("the app was stopped together with its caller");
}
