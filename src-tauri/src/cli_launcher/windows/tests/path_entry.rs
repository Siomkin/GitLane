use std::fs;

use super::super::{
    CliLauncherState, inspect_status, install_with, read_existing_path_managed, refresh_with,
};
use super::{FakeWindowsEnv, TestDir, make_paths};

#[test]
fn refresh_rewrites_an_outdated_launcher_but_keeps_a_removed_path_entry_removed() {
    let tmp = TestDir::new("refresh");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Tools");
    install_with(&paths, &env).expect("initial install");
    let current = fs::read_to_string(&paths.shim_path).expect("read shim");
    let outdated = format!("{current}rem earlier version\r\n");

    fs::write(&paths.shim_path, &outdated).expect("outdate shim");
    refresh_with(&paths, &env).expect("refresh");
    assert_eq!(fs::read_to_string(&paths.shim_path).unwrap(), current);

    // The user removed the entry, but this process started with the older PATH.
    env.process_path.replace(env.current_path());
    env.set_path(r"C:\Tools");
    fs::write(&paths.shim_path, &outdated).expect("outdate shim");
    refresh_with(&paths, &env).expect("refresh without a PATH entry");
    assert_eq!(env.current_path(), r"C:\Tools");
    assert_eq!(fs::read_to_string(&paths.shim_path).unwrap(), outdated);
}

#[test]
fn inspect_status_omits_setx_hint_and_install_repairs_missing_path() {
    let tmp = TestDir::new("repair-path");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Tools");
    install_with(&paths, &env).expect("initial install");

    // Simulate user removing bin_dir from HKCU\Environment\Path while shim stays installed.
    env.set_path(r"C:\Tools");
    let status = inspect_status(&paths, &env).expect("inspect status");
    assert_eq!(status.state, CliLauncherState::Installed);
    assert!(!status.on_path);
    assert!(status.path_hint.is_none());

    // Re-running install repairs HKCU\Environment\Path without losing ownership.
    let repaired = install_with(&paths, &env).expect("repair install");
    assert_eq!(repaired.state, CliLauncherState::Installed);
    assert!(repaired.on_path);
    assert!(read_existing_path_managed(&paths));
}
