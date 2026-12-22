use std::fs;

use super::super::{CliLauncherState, inspect_status, install_with, uninstall_with};
use super::{FakeWindowsEnv, TestDir, make_paths};

#[test]
fn git_bash_script_is_installed_updated_and_removed_with_the_batch_shim() {
    let tmp = TestDir::new("git-bash");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Tools");

    install_with(&paths, &env).expect("install");
    let script = fs::read_to_string(&paths.bash_path).expect("read Git Bash script");
    assert!(
        script.contains("nohup 'C:/Program Files/GitLane/GitLane.exe' \"$@\""),
        "{script}"
    );

    // An install from before the script existed is offered an update.
    fs::remove_file(&paths.bash_path).expect("remove script");
    let stale = inspect_status(&paths, &env).expect("inspect status");
    assert_eq!(stale.state, CliLauncherState::NeedsUpdate);
    assert!(stale.usable, "gitlane.cmd still starts this GitLane");
    let updated = install_with(&paths, &env).expect("update");
    assert_eq!(updated.state, CliLauncherState::Installed);

    uninstall_with(&paths, &env).expect("uninstall");
    assert!(
        !paths.bash_path.exists(),
        "uninstall must remove the script"
    );
}

#[test]
fn a_users_own_git_bash_script_is_left_alone() {
    let tmp = TestDir::new("git-bash-unmanaged");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    fs::create_dir_all(&paths.bin_dir).expect("create bin dir");
    fs::write(&paths.bash_path, "#!/bin/sh\necho mine\n").expect("write user script");
    let env = FakeWindowsEnv::new(r"C:\Tools");

    let installed = install_with(&paths, &env).expect("install beside the user's script");
    assert_eq!(installed.state, CliLauncherState::Installed);
    let removed = uninstall_with(&paths, &env).expect("uninstall beside the user's script");
    assert_eq!(removed.state, CliLauncherState::NotInstalled);
    assert_eq!(env.current_path(), r"C:\Tools");
    assert_eq!(
        fs::read_to_string(&paths.bash_path).expect("read user script"),
        "#!/bin/sh\necho mine\n"
    );
}

#[test]
fn failed_path_write_rolls_back_the_git_bash_script() {
    let tmp = TestDir::new("git-bash-rollback");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Tools");
    env.fail_write.set(true);

    assert!(install_with(&paths, &env).is_err());
    assert!(!paths.bash_path.exists());
}

#[cfg(unix)]
#[test]
fn uninstall_stops_before_any_change_when_the_script_is_locked() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = TestDir::new("git-bash-locked");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Tools");
    install_with(&paths, &env).expect("install");
    let path_before = env.current_path();

    let set_mode = |mode| {
        fs::set_permissions(&paths.bash_path, fs::Permissions::from_mode(mode)).expect("chmod")
    };
    set_mode(0o000);
    assert!(uninstall_with(&paths, &env).is_err());
    assert!(
        paths.shim_path.exists(),
        "still installed, so it can be retried"
    );
    assert_eq!(env.current_path(), path_before);

    set_mode(0o644);
    uninstall_with(&paths, &env).expect("retry uninstall");
    assert!(!paths.bash_path.exists());
}
