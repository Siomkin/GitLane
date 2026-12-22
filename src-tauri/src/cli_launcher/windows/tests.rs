mod git_bash;

use std::cell::{Cell, RefCell};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use super::{
    CliLauncherState, LauncherProfile, UserPathKind, UserPathValue, WindowsEnv, WindowsPaths,
    inspect_status, install_with, read_existing_path_managed, uninstall_with,
};

struct TestDir(PathBuf);

impl TestDir {
    fn new(label: &str) -> Self {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock after epoch")
            .as_nanos();
        let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "gitlane-win-cli-{label}-{}-{nanos}-{seq}",
            std::process::id()
        ));
        fs::create_dir_all(&path).expect("create temp test dir");
        Self(path)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TestDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

struct FakeWindowsEnv {
    user_path: RefCell<UserPathValue>,
    fail_read: Cell<bool>,
    fail_write: Cell<bool>,
    write_calls: Cell<usize>,
    broadcast_calls: Cell<usize>,
}

impl FakeWindowsEnv {
    fn new(initial_path: &str) -> Self {
        Self::with_kind(initial_path, UserPathKind::ExpandString)
    }

    fn with_kind(initial_path: &str, kind: UserPathKind) -> Self {
        Self {
            user_path: RefCell::new(UserPathValue {
                value: initial_path.to_owned(),
                kind,
            }),
            fail_read: Cell::new(false),
            fail_write: Cell::new(false),
            write_calls: Cell::new(0),
            broadcast_calls: Cell::new(0),
        }
    }

    fn current_path(&self) -> String {
        self.user_path.borrow().value.clone()
    }

    fn current_kind(&self) -> UserPathKind {
        self.user_path.borrow().kind
    }

    fn set_path(&self, value: &str) {
        self.user_path.borrow_mut().value = value.to_owned();
    }
}

impl WindowsEnv for FakeWindowsEnv {
    fn read_user_path(&self) -> Result<UserPathValue, String> {
        if self.fail_read.get() {
            return Err("registry read denied".to_owned());
        }
        Ok(self.user_path.borrow().clone())
    }

    fn write_user_path(&self, value: &UserPathValue) -> Result<(), String> {
        self.write_calls.set(self.write_calls.get() + 1);
        if self.fail_write.get() {
            return Err("registry write denied".to_owned());
        }
        *self.user_path.borrow_mut() = value.clone();
        Ok(())
    }

    fn broadcast_environment_change(&self) {
        self.broadcast_calls.set(self.broadcast_calls.get() + 1);
    }

    fn process_path(&self) -> String {
        String::new()
    }
}

fn make_paths(dir: &Path, target_exe: &str) -> WindowsPaths {
    let profile = LauncherProfile::Release;
    let bin_dir = dir.join("bin");
    let shim_path = bin_dir.join(profile.windows_command_name());
    let bash_path = bin_dir.join(profile.unix_command_name());
    WindowsPaths {
        profile,
        bin_dir,
        shim_path,
        bash_path,
        local_app_data: r"C:\Users\alice\AppData\Local".to_owned(),
        target_exe: target_exe.to_owned(),
    }
}

#[test]
fn install_aborts_before_writing_when_user_path_read_fails() {
    let tmp = TestDir::new("read-fail");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Windows\System32;C:\Tools");
    env.fail_read.set(true);

    let err = install_with(&paths, &env).expect_err("registry read error must abort install");
    assert!(
        err.contains("registry read denied"),
        "unexpected err: {err}"
    );
    assert!(
        !paths.shim_path.exists(),
        "shim must not be created when PATH read fails"
    );
    assert_eq!(
        env.write_calls.get(),
        0,
        "registry must never be written when PATH read fails"
    );
    assert_eq!(
        env.current_path(),
        r"C:\Windows\System32;C:\Tools",
        "existing user PATH entries must remain intact"
    );
}

#[test]
fn install_rolls_back_shim_when_path_write_fails_and_retry_keeps_ownership() {
    let tmp = TestDir::new("write-fail");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Tools");
    env.fail_write.set(true);

    let err = install_with(&paths, &env).expect_err("registry write error must fail install");
    assert!(
        err.contains("registry write denied"),
        "unexpected err: {err}"
    );
    assert!(
        !paths.shim_path.exists(),
        "fresh shim must be rolled back when PATH write fails"
    );
    assert_eq!(env.broadcast_calls.get(), 0);

    env.fail_write.set(false);
    let installed = install_with(&paths, &env).expect("retry install should succeed");
    assert_eq!(installed.state, CliLauncherState::Installed);
    assert!(installed.on_path);
    assert!(read_existing_path_managed(&paths));
    assert_eq!(env.broadcast_calls.get(), 1);

    let removed = uninstall_with(&paths, &env).expect("uninstall should succeed");
    assert_eq!(removed.state, CliLauncherState::NotInstalled);
    assert_eq!(
        env.current_path(),
        r"C:\Tools",
        "uninstall must remove GitLane PATH entry while preserving unrelated entries"
    );
    assert_eq!(env.broadcast_calls.get(), 2);
}

#[test]
fn install_does_not_mutate_path_when_shim_write_fails() {
    let tmp = TestDir::new("shim-fail");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    fs::write(&paths.bin_dir, b"not a directory").expect("create blocking file");
    let env = FakeWindowsEnv::new(r"C:\Tools");

    assert!(
        install_with(&paths, &env).is_err(),
        "install must fail when shim directory cannot be created"
    );
    assert_eq!(
        env.write_calls.get(),
        0,
        "PATH must not be mutated before shim write succeeds"
    );
    assert_eq!(env.current_path(), r"C:\Tools");

    fs::remove_file(&paths.bin_dir).expect("remove blocking file");
    let installed = install_with(&paths, &env).expect("retry install should succeed");
    assert_eq!(installed.state, CliLauncherState::Installed);
    assert!(
        read_existing_path_managed(&paths),
        "retry after failed shim write must still record path_managed=true"
    );
}

#[test]
fn install_update_restores_previous_shim_when_path_write_fails() {
    let tmp = TestDir::new("update-rollback");
    let old_paths = make_paths(tmp.path(), r"C:\Old\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Tools");
    install_with(&old_paths, &env).expect("initial install");
    let old_content = fs::read_to_string(&old_paths.shim_path).expect("read initial shim");

    env.set_path(r"C:\Tools");
    env.fail_write.set(true);

    let new_paths = make_paths(tmp.path(), r"C:\New\GitLane.exe");
    assert!(install_with(&new_paths, &env).is_err());
    assert_eq!(
        fs::read_to_string(&new_paths.shim_path).expect("read rolled-back shim"),
        old_content,
        "failed update must restore the previous shim content"
    );
}

#[test]
fn uninstall_preserves_shim_and_ownership_when_path_cleanup_fails() {
    let tmp = TestDir::new("uninstall-retry");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Tools");
    install_with(&paths, &env).expect("initial install");

    env.fail_read.set(true);
    assert!(uninstall_with(&paths, &env).is_err());
    assert!(paths.shim_path.exists(), "shim must stay on disk");
    assert!(
        read_existing_path_managed(&paths),
        "path_managed metadata must remain intact after failed PATH read"
    );

    env.fail_read.set(false);
    env.fail_write.set(true);
    assert!(uninstall_with(&paths, &env).is_err());
    assert!(paths.shim_path.exists(), "shim must stay on disk");
    assert_eq!(
        inspect_status(&paths, &env).expect("inspect status").state,
        CliLauncherState::Installed,
        "UI must still see Installed so the user can retry uninstall"
    );

    env.fail_write.set(false);
    let after = uninstall_with(&paths, &env).expect("retry uninstall should succeed");
    assert_eq!(after.state, CliLauncherState::NotInstalled);
    assert!(!paths.shim_path.exists());
    assert_eq!(env.current_path(), r"C:\Tools");
}

#[test]
fn uninstall_preserves_preexisting_user_path_entry() {
    let tmp = TestDir::new("preexisting-path");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let pre_existing = format!(r"C:\Tools;{}", paths.bin_dir.display());
    let env = FakeWindowsEnv::new(&pre_existing);

    let installed = install_with(&paths, &env).expect("install with pre-existing PATH");
    assert_eq!(installed.state, CliLauncherState::Installed);
    assert!(!read_existing_path_managed(&paths));
    assert_eq!(env.write_calls.get(), 0);

    let removed = uninstall_with(&paths, &env).expect("uninstall");
    assert_eq!(removed.state, CliLauncherState::NotInstalled);
    assert_eq!(env.current_path(), pre_existing);
    assert_eq!(env.write_calls.get(), 0);
}

#[cfg(unix)]
#[test]
fn uninstall_rolls_back_path_when_shim_removal_fails() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = TestDir::new("uninstall-rollback");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::with_kind(r"C:\Tools;C:\%LITERAL%", UserPathKind::String);
    install_with(&paths, &env).expect("initial install");
    let path_with_bin = env.current_path();

    fs::set_permissions(&paths.bin_dir, fs::Permissions::from_mode(0o555))
        .expect("make bin_dir read-only");
    let result = uninstall_with(&paths, &env);
    fs::set_permissions(&paths.bin_dir, fs::Permissions::from_mode(0o755))
        .expect("restore bin_dir permissions");

    assert!(result.is_err());
    assert!(paths.shim_path.exists());
    assert_eq!(env.current_path(), path_with_bin);
    assert_eq!(env.current_kind(), UserPathKind::String);
    assert_eq!(env.broadcast_calls.get(), 1);
}

#[test]
fn inspect_status_propagates_registry_read_errors() {
    let tmp = TestDir::new("status-read-fail");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Tools");
    env.fail_read.set(true);

    let err = inspect_status(&paths, &env).expect_err("status must propagate registry read errors");
    assert!(err.contains("registry read denied"), "err: {err}");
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

#[cfg(unix)]
#[test]
fn install_update_preserves_existing_shim_when_atomic_write_fails() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = TestDir::new("atomic-update-fail");
    let old_paths = make_paths(tmp.path(), r"C:\Old\GitLane.exe");
    let env = FakeWindowsEnv::new(r"C:\Tools");
    install_with(&old_paths, &env).expect("initial install");
    let original_content = fs::read_to_string(&old_paths.shim_path).expect("read original shim");
    let path_before = env.current_path();
    let writes_before = env.write_calls.get();

    // Make `bin_dir` read-only so writing the temp sibling fails during update.
    fs::set_permissions(&old_paths.bin_dir, fs::Permissions::from_mode(0o555))
        .expect("make bin_dir read-only");
    let new_paths = make_paths(tmp.path(), r"C:\New\GitLane.exe");
    let result = install_with(&new_paths, &env);
    fs::set_permissions(&old_paths.bin_dir, fs::Permissions::from_mode(0o755))
        .expect("restore bin_dir permissions");

    assert!(result.is_err());
    assert_eq!(
        fs::read_to_string(&old_paths.shim_path).expect("existing shim must remain readable"),
        original_content
    );
    assert!(read_existing_path_managed(&old_paths));
    assert_eq!(env.current_path(), path_before);
    assert_eq!(env.write_calls.get(), writes_before);
}

#[test]
fn install_and_uninstall_preserve_reg_sz_registry_value_type() {
    let tmp = TestDir::new("preserve-reg-sz");
    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::with_kind(r"C:\Tools;C:\%LITERAL%", UserPathKind::String);

    install_with(&paths, &env).expect("install with REG_SZ user PATH");
    assert_eq!(env.current_kind(), UserPathKind::String);

    uninstall_with(&paths, &env).expect("uninstall with REG_SZ user PATH");
    assert_eq!(env.current_kind(), UserPathKind::String);
    assert_eq!(env.current_path(), r"C:\Tools;C:\%LITERAL%");
}

#[test]
fn inspect_status_detects_shadowing_executable_earlier_on_windows_path() {
    let tmp = TestDir::new("win-shadow");
    let earlier = tmp.path().join("earlier");
    fs::create_dir_all(&earlier).expect("create earlier dir");
    let shadow = earlier.join("gitlane.exe");
    fs::write(&shadow, b"MZ").expect("write shadow exe");

    let paths = make_paths(tmp.path(), r"C:\Program Files\GitLane\GitLane.exe");
    let env = FakeWindowsEnv::new(&earlier.to_string_lossy());
    let installed = install_with(&paths, &env).expect("install");
    assert_eq!(installed.state, CliLauncherState::Installed);
    assert_eq!(
        installed.shadowed_by,
        Some(shadow.to_string_lossy().into_owned())
    );
}
