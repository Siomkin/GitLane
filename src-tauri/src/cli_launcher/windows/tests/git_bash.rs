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
    let updated = install_with(&paths, &env).expect("update");
    assert_eq!(updated.state, CliLauncherState::Installed);

    uninstall_with(&paths, &env).expect("uninstall");
    assert!(
        !paths.bash_path.exists(),
        "uninstall must remove the script"
    );
}

#[test]
fn unmanaged_file_at_the_git_bash_path_is_a_conflict() {
    let tmp = TestDir::new("git-bash-conflict");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    fs::create_dir_all(&paths.bin_dir).expect("create bin dir");
    fs::write(&paths.bash_path, "#!/bin/sh\necho mine\n").expect("write user script");
    let env = FakeWindowsEnv::new(r"C:\Tools");

    let status = inspect_status(&paths, &env).expect("inspect status");
    assert_eq!(status.state, CliLauncherState::Conflict);
    assert_eq!(status.path, paths.bash_path.to_string_lossy());
    assert!(install_with(&paths, &env).is_err());
    assert!(uninstall_with(&paths, &env).is_err());
    assert_eq!(
        fs::read_to_string(&paths.bash_path).expect("read user script"),
        "#!/bin/sh\necho mine\n"
    );
    assert!(!paths.shim_path.exists());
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
