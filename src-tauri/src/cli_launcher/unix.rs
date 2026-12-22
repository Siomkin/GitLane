//! Unix (macOS & Linux) implementation of the `gitlane` command-line launcher.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use super::shim::{
    LauncherProfile, ShimInspection, format_posix_path_hint, inspect_shim, read_shim_header,
    render_posix_shim, unix_path_contains_dir,
};
use super::{CliLauncherState, CliLauncherStatus};

const DEV_DIR_ENV: &str = "GITLANE_CLI_LAUNCHER_DIR";

/// Environment inputs for Unix launcher resolution (injectable for unit tests).
pub(super) struct UnixEnv {
    pub(super) profile: LauncherProfile,
    pub(super) target_exe: PathBuf,
    pub(super) home: Option<PathBuf>,
    pub(super) candidate_dirs: Vec<PathBuf>,
    pub(super) fallback_dir: PathBuf,
    pub(super) path_env: String,
}

impl UnixEnv {
    pub(super) fn from_system() -> Result<Self, String> {
        let profile = LauncherProfile::current();
        let home = std::env::var_os("HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from);
        let target_exe = resolve_target_executable()?;
        let path_env = crate::shell::path();

        // Debug builds honor `GITLANE_CLI_LAUNCHER_DIR` (ignored in release) so
        // `bun run tauri dev` verification can stay inside an isolated directory.
        if profile == LauncherProfile::Dev
            && let Some(raw_override) = std::env::var_os(DEV_DIR_ENV)
            && !raw_override.is_empty()
        {
            let override_dir = PathBuf::from(raw_override);
            if override_dir.is_absolute() {
                return Ok(Self {
                    profile,
                    target_exe,
                    home,
                    candidate_dirs: vec![override_dir.clone()],
                    fallback_dir: override_dir,
                    path_env,
                });
            }
        }

        let fallback_dir = default_user_bin_dir(home.as_deref())?;
        let candidate_dirs = if cfg!(target_os = "macos") {
            vec![
                PathBuf::from("/usr/local/bin"),
                PathBuf::from("/opt/homebrew/bin"),
                fallback_dir.clone(),
            ]
        } else {
            vec![fallback_dir.clone()]
        };

        Ok(Self {
            profile,
            target_exe,
            home,
            candidate_dirs,
            fallback_dir,
            path_env,
        })
    }
}

pub(super) fn status() -> Result<CliLauncherStatus, String> {
    let env = UnixEnv::from_system()?;
    Ok(status_in(&env))
}

pub(super) fn install() -> Result<CliLauncherStatus, String> {
    let env = UnixEnv::from_system()?;
    install_in(&env)
}

pub(super) fn uninstall() -> Result<CliLauncherStatus, String> {
    let env = UnixEnv::from_system()?;
    uninstall_in(&env)
}

pub(super) fn status_in(env: &UnixEnv) -> CliLauncherStatus {
    inspect_in(env).1
}

fn inspect_in(env: &UnixEnv) -> (PathBuf, CliLauncherStatus) {
    let path = resolve_launcher_path(env);
    let target = env.target_exe.to_string_lossy().into_owned();
    let dir = path.parent().unwrap_or(&env.fallback_dir);
    let on_path = unix_path_contains_dir(&env.path_env, dir);
    let path_hint = (!on_path)
        .then(|| format_posix_path_hint(dir, env.home.as_deref()))
        .flatten();

    let mut usable = false;
    let state = match fs::symlink_metadata(&path) {
        Err(_) => CliLauncherState::NotInstalled,
        Ok(meta) => {
            if !meta.file_type().is_file() {
                CliLauncherState::Conflict
            } else {
                let is_executable = meta.permissions().mode() & 0o100 != 0;
                match read_shim_header(&path) {
                    Ok(content) => match inspect_shim(&content, env.profile.posix_marker()) {
                        ShimInspection::Unmanaged => CliLauncherState::Conflict,
                        ShimInspection::Owned {
                            target: Some(recorded),
                            ..
                        } if is_executable
                            && env.target_exe.to_str() == Some(recorded.as_str()) =>
                        {
                            usable = true;
                            if render_posix_shim(&recorded, env.profile)
                                .is_ok_and(|current| current == content)
                            {
                                CliLauncherState::Installed
                            } else {
                                CliLauncherState::NeedsUpdate
                            }
                        }
                        ShimInspection::Owned { .. } => CliLauncherState::NeedsUpdate,
                    },
                    Err(_) => CliLauncherState::Conflict,
                }
            }
        }
    };

    let command = env.profile.unix_command_name();
    let shadowed_by = (usable && on_path)
        .then(|| find_shadowing_executable(&env.path_env, &path, command))
        .flatten();

    let status = CliLauncherStatus {
        state,
        command: command.to_owned(),
        usable,
        path: path.to_string_lossy().into_owned(),
        target,
        on_path,
        path_hint,
        shadowed_by,
    };
    (path, status)
}

pub(super) fn install_in(env: &UnixEnv) -> Result<CliLauncherStatus, String> {
    let (path, current) = inspect_in(env);
    if current.state == CliLauncherState::Conflict {
        return Err(format!(
            "Refusing to overwrite unmanaged file at {}",
            current.path
        ));
    }

    let target = env
        .target_exe
        .to_str()
        .ok_or_else(|| "executable path is not valid UTF-8".to_owned())?;
    let parent = path
        .parent()
        .ok_or_else(|| format!("invalid launcher path: {}", path.display()))?;
    fs::create_dir_all(parent)
        .map_err(|err| format!("failed to create {}: {err}", parent.display()))?;

    let content = render_posix_shim(target, env.profile)?;
    write_executable_atomic(parent, &path, &content)?;
    Ok(status_in(env))
}

pub(super) fn uninstall_in(env: &UnixEnv) -> Result<CliLauncherStatus, String> {
    let (path, current) = inspect_in(env);
    match current.state {
        CliLauncherState::NotInstalled => Ok(current),
        CliLauncherState::Conflict => Err(format!(
            "Refusing to remove unmanaged file at {}",
            current.path
        )),
        CliLauncherState::Installed | CliLauncherState::NeedsUpdate => {
            fs::remove_file(&path)
                .map_err(|err| format!("failed to remove {}: {err}", path.display()))?;
            Ok(status_in(env))
        }
    }
}

fn resolve_target_executable() -> Result<PathBuf, String> {
    let exe = std::env::current_exe()
        .map_err(|err| format!("failed to resolve current executable: {err}"))?;
    #[cfg(target_os = "linux")]
    if let Some(appimage) = own_appimage(
        &exe,
        std::env::var_os("APPIMAGE").map(PathBuf::from),
        std::env::var_os("APPDIR").map(PathBuf::from),
    ) {
        return Ok(appimage);
    }
    Ok(exe)
}

/// The AppImage `exe` runs from. An editor or terminal that is itself an
/// AppImage leaks its own `APPIMAGE`/`APPDIR` to GitLane, so the variable counts
/// only when `exe` is inside the mounted `APPDIR`.
#[cfg(any(target_os = "linux", test))]
fn own_appimage(exe: &Path, appimage: Option<PathBuf>, appdir: Option<PathBuf>) -> Option<PathBuf> {
    // `current_exe` has symlinks resolved; `APPDIR` may not.
    let appdir = fs::canonicalize(appdir?).ok()?;
    appimage.filter(|path| !path.as_os_str().is_empty() && exe.starts_with(appdir))
}

fn default_user_bin_dir(home: Option<&Path>) -> Result<PathBuf, String> {
    #[cfg(target_os = "linux")]
    if let Some(xdg) = std::env::var_os("XDG_BIN_HOME")
        && !xdg.is_empty()
    {
        let dir = PathBuf::from(xdg);
        if dir.is_absolute() {
            return Ok(dir);
        }
    }

    let home = home.ok_or_else(|| "HOME environment variable is not set".to_owned())?;
    Ok(home.join(".local").join("bin"))
}

fn resolve_launcher_path(env: &UnixEnv) -> PathBuf {
    let cmd = env.profile.unix_command_name();
    let marker = env.profile.posix_marker();

    // 1. Prefer an existing GitLane-owned launcher so status/update/uninstall
    //    always target where it was installed.
    for dir in &env.candidate_dirs {
        let candidate = dir.join(cmd);
        if let Ok(meta) = fs::symlink_metadata(&candidate)
            && meta.file_type().is_file()
            && let Ok(content) = read_shim_header(&candidate)
            && matches!(inspect_shim(&content, marker), ShimInspection::Owned { .. })
        {
            return candidate;
        }
    }

    // 2. Otherwise pick the first existing, writable standard directory.
    for dir in &env.candidate_dirs {
        if dir.is_dir() && is_dir_writable(dir) {
            return dir.join(cmd);
        }
    }

    // 3. Fall back to the per-user bin directory (created on install).
    env.fallback_dir.join(cmd)
}

fn find_shadowing_executable(path_env: &str, launcher_path: &Path, cmd: &str) -> Option<String> {
    let launcher_dir = launcher_path.parent()?;
    let launcher_dir_norm = launcher_dir.to_string_lossy();
    let launcher_dir_trimmed = launcher_dir_norm.trim_end_matches('/');
    let launcher_canon = fs::canonicalize(launcher_path).ok();

    for entry in path_env.split(':').filter(|entry| !entry.is_empty()) {
        if entry.trim_end_matches('/') == launcher_dir_trimmed {
            return None;
        }
        let candidate = Path::new(entry).join(cmd);
        let Ok(meta) = fs::metadata(&candidate) else {
            continue;
        };
        if !meta.is_file() || meta.permissions().mode() & 0o111 == 0 {
            continue;
        }
        if launcher_canon.is_some() && fs::canonicalize(&candidate).ok() == launcher_canon {
            return None;
        }
        return Some(candidate.to_string_lossy().into_owned());
    }
    None
}

fn is_dir_writable(dir: &Path) -> bool {
    let Ok(c_path) = std::ffi::CString::new(dir.as_os_str().as_encoded_bytes()) else {
        return false;
    };
    // SAFETY: `c_path` is a valid NUL-terminated C string; `libc::access` only
    // reads the path and checks directory write/execute permission bits.
    unsafe { libc::access(c_path.as_ptr(), libc::W_OK | libc::X_OK) == 0 }
}

fn write_executable_atomic(parent: &Path, target: &Path, content: &str) -> Result<(), String> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    let temp = parent.join(format!(
        ".gitlane-cli-{}-{nanos}-{seq}.tmp",
        std::process::id()
    ));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o755)
        .open(&temp)
        .map_err(|err| format!("failed to create temporary launcher: {err}"))?;
    if let Err(err) = file.write_all(content.as_bytes()) {
        drop(file);
        let _ = fs::remove_file(&temp);
        return Err(format!("failed to write temporary launcher: {err}"));
    }
    drop(file);
    // Re-apply 0o755 explicitly so a restrictive process umask cannot strip execute bits.
    if let Err(err) = fs::set_permissions(&temp, fs::Permissions::from_mode(0o755)) {
        let _ = fs::remove_file(&temp);
        return Err(format!("failed to chmod launcher: {err}"));
    }
    if let Err(err) = fs::rename(&temp, target) {
        let _ = fs::remove_file(&temp);
        return Err(format!(
            "failed to install launcher at {}: {err}",
            target.display()
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    mod launch;

    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::{UnixEnv, install_in, own_appimage, status_in, uninstall_in};
    use crate::cli_launcher::CliLauncherState;
    use crate::cli_launcher::shim::LauncherProfile;

    fn unique_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock after epoch")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "gitlane-cli-launcher-{label}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    #[test]
    fn appimage_counts_only_when_the_executable_runs_from_it() {
        let root = fs::canonicalize(unique_temp_dir("appimage")).expect("canonical temp dir");
        let ours = root.join("GitLane.AppImage");
        assert_eq!(
            own_appimage(
                &root.join("usr/bin/GitLane"),
                Some(ours.clone()),
                Some(root.clone())
            ),
            Some(ours),
            "an executable inside APPDIR belongs to that AppImage"
        );
        assert_eq!(
            own_appimage(
                &PathBuf::from("/usr/bin/GitLane"),
                Some(root.join("Editor.AppImage")),
                Some(root.clone())
            ),
            None,
            "a variable inherited from another AppImage must be ignored"
        );
        fs::remove_dir_all(&root).expect("remove temp test dir");
    }

    #[test]
    fn install_update_and_uninstall_roundtrip_in_temp_dir() {
        let root = unique_temp_dir("roundtrip");
        let bin_dir = root.join("local-bin");
        let exe_v1 = root.join("GitLane v1's $App");
        let exe_v2 = root.join("GitLane v2");

        let env_v1 = UnixEnv {
            profile: LauncherProfile::Release,
            target_exe: exe_v1,
            home: Some(root.clone()),
            candidate_dirs: vec![bin_dir.clone()],
            fallback_dir: bin_dir.clone(),
            path_env: "/usr/bin:/bin".to_owned(),
        };

        let initial = status_in(&env_v1);
        assert_eq!(
            initial.state,
            CliLauncherState::NotInstalled,
            "should start notInstalled"
        );
        assert!(!initial.on_path, "temp bin dir should not be on PATH");
        assert!(
            initial.path_hint.is_some(),
            "missing PATH dir should include pathHint"
        );

        let installed = install_in(&env_v1).expect("install launcher");
        assert_eq!(
            installed.state,
            CliLauncherState::Installed,
            "state should be installed"
        );
        let mode = fs::metadata(&installed.path)
            .expect("launcher metadata")
            .permissions()
            .mode();
        assert_eq!(mode & 0o111, 0o111, "installed launcher must be executable");

        // Moving the executable causes needsUpdate, and re-installing updates in place.
        let env_v2 = UnixEnv {
            target_exe: exe_v2,
            path_env: format!("/usr/bin:{}", bin_dir.display()),
            ..env_v1
        };
        let stale = status_in(&env_v2);
        assert_eq!(
            stale.state,
            CliLauncherState::NeedsUpdate,
            "moved exe should report needsUpdate"
        );
        assert!(stale.on_path, "bin dir on PATH should report onPath=true");
        assert!(
            stale.path_hint.is_none(),
            "on-PATH dir should omit pathHint"
        );

        let updated = install_in(&env_v2).expect("update launcher");
        assert_eq!(
            updated.state,
            CliLauncherState::Installed,
            "update should restore installed state"
        );

        let removed = uninstall_in(&env_v2).expect("uninstall launcher");
        assert_eq!(
            removed.state,
            CliLauncherState::NotInstalled,
            "uninstall should remove shim"
        );
        assert!(
            !PathBuf::from(&updated.path).exists(),
            "shim file should be deleted"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn refuses_to_overwrite_or_delete_unmanaged_file() {
        let root = unique_temp_dir("conflict");
        let bin_dir = root.join("bin");
        fs::create_dir_all(&bin_dir).expect("create bin dir");
        let existing = bin_dir.join("gitlane");
        fs::write(&existing, "#!/bin/sh\necho custom\n").expect("write custom script");

        let env = UnixEnv {
            profile: LauncherProfile::Release,
            target_exe: root.join("GitLane"),
            home: Some(root.clone()),
            candidate_dirs: vec![bin_dir.clone()],
            fallback_dir: bin_dir,
            path_env: "/usr/bin".to_owned(),
        };

        let status = status_in(&env);
        assert_eq!(
            status.state,
            CliLauncherState::Conflict,
            "unmanaged file must report conflict"
        );
        assert!(
            install_in(&env).is_err(),
            "install must refuse to overwrite unmanaged file"
        );
        assert!(
            uninstall_in(&env).is_err(),
            "uninstall must refuse to delete unmanaged file"
        );
        assert_eq!(
            fs::read_to_string(&existing).expect("read custom script"),
            "#!/bin/sh\necho custom\n",
            "unmanaged file contents must remain intact"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn debug_profile_is_isolated_from_release_launcher() {
        let root = unique_temp_dir("isolation");
        let bin_dir = root.join("bin");
        fs::create_dir_all(&bin_dir).expect("create bin dir");

        let release_env = UnixEnv {
            profile: LauncherProfile::Release,
            target_exe: root.join("ReleaseGitLane"),
            home: Some(root.clone()),
            candidate_dirs: vec![bin_dir.clone()],
            fallback_dir: bin_dir.clone(),
            path_env: "/usr/bin".to_owned(),
        };
        let release = install_in(&release_env).expect("install release launcher");
        let release_content = fs::read_to_string(&release.path).expect("read release shim");

        let dev_env = UnixEnv {
            profile: LauncherProfile::Dev,
            target_exe: root.join("DebugGitLane"),
            home: Some(root.clone()),
            candidate_dirs: vec![bin_dir.clone()],
            fallback_dir: bin_dir,
            path_env: "/usr/bin".to_owned(),
        };
        let dev = install_in(&dev_env).expect("install dev launcher");
        assert_ne!(
            dev.path, release.path,
            "dev launcher must use a distinct path"
        );
        let _ = uninstall_in(&dev_env).expect("uninstall dev launcher");

        assert_eq!(
            fs::read_to_string(&release.path).expect("release shim must survive dev uninstall"),
            release_content,
            "release shim must be untouched by dev install/uninstall"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn install_rejects_non_utf8_target_executable_without_writing() {
        use std::ffi::OsString;
        use std::os::unix::ffi::OsStringExt;

        let root = unique_temp_dir("non-utf8-exe");
        let bin_dir = root.join("bin");
        let bad_exe = PathBuf::from(OsString::from_vec(b"/opt/bad-\xff/GitLane".to_vec()));

        let env = UnixEnv {
            profile: LauncherProfile::Release,
            target_exe: bad_exe,
            home: Some(root.clone()),
            candidate_dirs: vec![bin_dir.clone()],
            fallback_dir: bin_dir.clone(),
            path_env: "/usr/bin".to_owned(),
        };

        assert!(
            install_in(&env).is_err(),
            "non-UTF-8 executable path must be rejected"
        );
        assert!(
            !bin_dir.join("gitlane").exists(),
            "rejected install must not write a launcher file"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn non_utf8_install_dir_never_redirects_to_lossy_sibling_directory() {
        use std::ffi::OsString;
        use std::os::unix::ffi::OsStringExt;

        let root = unique_temp_dir("non-utf8-dir");
        let raw_dir = root.join(OsString::from_vec(b"bin-\xff".to_vec()));
        let lossy_dir = root.join("bin-\u{FFFD}");
        fs::create_dir_all(&raw_dir).expect("create non-utf8 dir");
        fs::create_dir_all(&lossy_dir).expect("create lossy sibling dir");

        // Plant an unmanaged file in the U+FFFD sibling directory that lossy
        // string reconstruction would otherwise hit.
        let unmanaged = lossy_dir.join("gitlane");
        fs::write(&unmanaged, "#!/bin/sh\necho unmanaged\n").expect("write unmanaged file");

        let env = UnixEnv {
            profile: LauncherProfile::Release,
            target_exe: root.join("GitLane"),
            home: Some(root.clone()),
            candidate_dirs: vec![raw_dir.clone()],
            fallback_dir: raw_dir.clone(),
            path_env: "/usr/bin".to_owned(),
        };

        let installed = install_in(&env).expect("install into raw non-utf8 dir");
        assert_eq!(installed.state, CliLauncherState::Installed);
        assert!(
            raw_dir.join("gitlane").exists(),
            "shim must be written to the original non-UTF-8 PathBuf"
        );
        assert_eq!(
            fs::read_to_string(&unmanaged).expect("read unmanaged sibling"),
            "#!/bin/sh\necho unmanaged\n",
            "unmanaged file in lossy U+FFFD sibling must not be overwritten"
        );

        let removed = uninstall_in(&env).expect("uninstall from raw non-utf8 dir");
        assert_eq!(removed.state, CliLauncherState::NotInstalled);
        assert!(
            !raw_dir.join("gitlane").exists(),
            "shim in raw non-UTF-8 dir must be removed"
        );
        assert_eq!(
            fs::read_to_string(&unmanaged).expect("read unmanaged sibling after uninstall"),
            "#!/bin/sh\necho unmanaged\n",
            "unmanaged file in lossy U+FFFD sibling must not be deleted on uninstall"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn non_executable_owned_shim_reports_needs_update_and_update_restores_mode() {
        let root = unique_temp_dir("non-exec");
        let bin_dir = root.join("bin");
        let env = UnixEnv {
            profile: LauncherProfile::Release,
            target_exe: root.join("GitLane"),
            home: Some(root.clone()),
            candidate_dirs: vec![bin_dir.clone()],
            fallback_dir: bin_dir.clone(),
            path_env: format!("/usr/bin:{}", bin_dir.display()),
        };

        let installed = install_in(&env).expect("install launcher");
        assert_eq!(installed.state, CliLauncherState::Installed);

        fs::set_permissions(&installed.path, fs::Permissions::from_mode(0o644))
            .expect("strip execute bit");
        assert_eq!(
            status_in(&env).state,
            CliLauncherState::NeedsUpdate,
            "owned shim missing execute permission must report needsUpdate"
        );

        let repaired = install_in(&env).expect("re-install to restore permissions");
        assert_eq!(repaired.state, CliLauncherState::Installed);
        let mode = fs::metadata(&repaired.path)
            .expect("repaired metadata")
            .permissions()
            .mode();
        assert_eq!(mode & 0o111, 0o111);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn detects_shadowing_executable_earlier_on_path() {
        let root = unique_temp_dir("shadow");
        let earlier_dir = root.join("earlier");
        let bin_dir = root.join("local-bin");
        fs::create_dir_all(&earlier_dir).expect("create earlier dir");

        let env = UnixEnv {
            profile: LauncherProfile::Release,
            target_exe: root.join("GitLane"),
            home: Some(root.clone()),
            candidate_dirs: vec![bin_dir.clone()],
            fallback_dir: bin_dir.clone(),
            path_env: format!("{}:{}", earlier_dir.display(), bin_dir.display()),
        };

        let installed = install_in(&env).expect("install launcher");
        assert_eq!(installed.shadowed_by, None);

        // Non-executable file earlier on PATH must not count as shadowing.
        let shadow_path = earlier_dir.join("gitlane");
        fs::write(&shadow_path, "#!/bin/sh\necho other\n").expect("write shadow file");
        fs::set_permissions(&shadow_path, fs::Permissions::from_mode(0o644))
            .expect("make shadow non-executable");
        assert_eq!(status_in(&env).shadowed_by, None);

        // Once executable, the earlier entry shadows the installed launcher.
        fs::set_permissions(&shadow_path, fs::Permissions::from_mode(0o755))
            .expect("make shadow executable");
        assert_eq!(
            status_in(&env).shadowed_by,
            Some(shadow_path.to_string_lossy().into_owned())
        );

        let _ = fs::remove_dir_all(&root);
    }
}
