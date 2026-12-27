//! Windows implementation of the `gitlane.cmd` command-line launcher, its
//! extensionless twin for Git Bash (which does not find `.cmd` files by bare
//! name), and ownership-tracked `HKCU\Environment\Path` management.

#[cfg(target_os = "windows")]
mod registry;
mod shims;
#[cfg(test)]
mod tests;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use super::shim::{
    LauncherProfile, ShimInspection, inspect_shim, read_shim_header, windows_path_add_dir,
    windows_path_contains_dir, windows_path_remove_dir,
};
use super::{CliLauncherState, CliLauncherStatus};
use shims::read_existing_path_managed;

#[cfg(target_os = "windows")]
const DEV_DIR_ENV: &str = "GITLANE_CLI_LAUNCHER_DIR";

struct WindowsPaths {
    profile: LauncherProfile,
    bin_dir: PathBuf,
    shim_path: PathBuf,
    /// The extensionless shell script beside `shim_path`, for Git Bash.
    bash_path: PathBuf,
    local_app_data: String,
    target_exe: String,
}

#[cfg(target_os = "windows")]
impl WindowsPaths {
    fn resolve() -> Result<Self, String> {
        let profile = LauncherProfile::current();
        let target_exe = std::env::current_exe()
            .map_err(|err| format!("failed to resolve current executable: {err}"))?
            .to_string_lossy()
            .into_owned();
        let local_app_data = local_app_data()?;
        let default_bin_dir = local_app_data
            .join("GitLane")
            .join(profile.windows_bin_dir_name());

        let bin_dir = if profile == LauncherProfile::Dev
            && let Some(raw) = std::env::var_os(DEV_DIR_ENV)
            && !raw.is_empty()
        {
            let override_dir = PathBuf::from(raw);
            if override_dir.is_absolute() {
                override_dir
            } else {
                default_bin_dir
            }
        } else {
            default_bin_dir
        };

        let shim_path = bin_dir.join(profile.windows_command_name());
        let bash_path = bin_dir.join(profile.unix_command_name());
        Ok(Self {
            profile,
            bin_dir,
            shim_path,
            bash_path,
            local_app_data: local_app_data.to_string_lossy().into_owned(),
            target_exe,
        })
    }
}

#[cfg(target_os = "windows")]
fn local_app_data() -> Result<PathBuf, String> {
    std::env::var_os("LOCALAPPDATA")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "LOCALAPPDATA environment variable is not set".to_owned())
}

/// Windows registry value type of `HKCU\Environment\Path`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum UserPathKind {
    /// `REG_SZ` — plain string without `%VAR%` expansion.
    String,
    /// `REG_EXPAND_SZ` — expandable string (default when creating `Path` fresh).
    ExpandString,
}

/// Snapshot of `HKCU\Environment\Path` preserving both its string contents and
/// its registry value type so updates and rollbacks never alter `%VAR%` semantics.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct UserPathValue {
    pub(super) value: String,
    pub(super) kind: UserPathKind,
}

trait WindowsEnv {
    fn read_user_path(&self) -> Result<UserPathValue, String>;
    fn write_user_path(&self, value: &UserPathValue) -> Result<(), String>;
    fn broadcast_environment_change(&self);
    fn process_path(&self) -> String;
}

#[cfg(target_os = "windows")]
pub(super) fn status() -> Result<CliLauncherStatus, String> {
    let paths = WindowsPaths::resolve()?;
    inspect_status(&paths, &registry::Win32Env)
}

#[cfg(target_os = "windows")]
pub(super) fn install() -> Result<CliLauncherStatus, String> {
    let paths = WindowsPaths::resolve()?;
    install_with(&paths, &registry::Win32Env)
}

#[cfg(target_os = "windows")]
pub(super) fn refresh() -> Result<(), String> {
    refresh_with(&WindowsPaths::resolve()?, &registry::Win32Env)
}

#[cfg(target_os = "windows")]
pub(super) fn uninstall() -> Result<CliLauncherStatus, String> {
    let paths = WindowsPaths::resolve()?;
    uninstall_with(&paths, &registry::Win32Env)
}

fn install_with(paths: &WindowsPaths, env: &dyn WindowsEnv) -> Result<CliLauncherStatus, String> {
    let current = inspect_status(paths, env)?;
    if current.state == CliLauncherState::Conflict {
        return Err(format!(
            "Refusing to overwrite unmanaged file at {}",
            current.path
        ));
    }

    let previous_shim = fs::read(&paths.shim_path).ok();
    let previous_bash = fs::read(&paths.bash_path).ok();
    let owns_bash = !paths.bash_path_is_unmanaged();
    let rollback = || {
        restore_file(paths, &paths.shim_path, previous_shim.as_deref());
        if owns_bash {
            restore_file(paths, &paths.bash_path, previous_bash.as_deref());
        }
    };
    let previously_managed = read_existing_path_managed(paths);

    let bin_dir_str = paths.bin_dir.to_string_lossy();
    let user_path = env.read_user_path()?;
    let (updated_path, added_now) = windows_path_add_dir(&user_path.value, &bin_dir_str);

    let path_managed = previously_managed || added_now;
    let content = paths.render_shim(path_managed)?;
    let bash_content = paths.render_bash_shim()?;

    fs::create_dir_all(&paths.bin_dir)
        .map_err(|err| format!("failed to create {}: {err}", paths.bin_dir.display()))?;
    let written =
        write_file_atomic(&paths.bin_dir, &paths.shim_path, content.as_bytes()).and_then(|()| {
            if !owns_bash {
                return Ok(());
            }
            write_file_atomic(&paths.bin_dir, &paths.bash_path, bash_content.as_bytes())
        });
    if let Err(err) = written {
        rollback();
        return Err(err);
    }

    if added_now {
        let updated_entry = UserPathValue {
            value: updated_path,
            kind: user_path.kind,
        };
        if let Err(err) = env.write_user_path(&updated_entry) {
            rollback();
            return Err(err);
        }
        env.broadcast_environment_change();
    }

    inspect_status(paths, env)
}

/// Installing adds a missing user `PATH` entry, so skip a launcher whose entry the
/// user removed. `on_path` cannot tell: it also accepts this process's older `PATH`.
fn refresh_with(paths: &WindowsPaths, env: &dyn WindowsEnv) -> Result<(), String> {
    let user_path = env.read_user_path()?.value;
    if inspect_status(paths, env)?.can_refresh()
        && windows_path_contains_dir(&user_path, &paths.bin_dir.to_string_lossy())
    {
        install_with(paths, env)?;
    }
    Ok(())
}

fn write_file_atomic(parent: &Path, target: &Path, bytes: &[u8]) -> Result<(), String> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    let temp = parent.join(format!(
        ".gitlane-cli-{}-{nanos}-{seq}.tmp",
        std::process::id()
    ));
    if let Err(err) = fs::write(&temp, bytes) {
        let _ = fs::remove_file(&temp);
        return Err(format!("failed to write temporary launcher: {err}"));
    }
    if let Err(err) = fs::rename(&temp, target) {
        let _ = fs::remove_file(&temp);
        return Err(format!("failed to replace {}: {err}", target.display()));
    }
    Ok(())
}

fn restore_file(paths: &WindowsPaths, path: &Path, previous: Option<&[u8]>) {
    let _ = match previous {
        Some(bytes) => write_file_atomic(&paths.bin_dir, path, bytes),
        None => fs::remove_file(path).map_err(|err| err.to_string()),
    };
}

fn remove_launcher_file(path: &Path) -> Result<(), String> {
    fs::remove_file(path).map_err(|err| format!("failed to remove {}: {err}", path.display()))
}

fn uninstall_with(paths: &WindowsPaths, env: &dyn WindowsEnv) -> Result<CliLauncherStatus, String> {
    let current = inspect_status(paths, env)?;
    match current.state {
        CliLauncherState::NotInstalled => Ok(current),
        CliLauncherState::Conflict => Err(format!(
            "Refusing to remove unmanaged file at {}",
            current.path
        )),
        CliLauncherState::Installed | CliLauncherState::NeedsUpdate => {
            // A script that cannot be read may be ours, so stop before changing
            // anything rather than leave it behind as if it were the user's.
            let previous_bash = if paths.bash_path.is_file() {
                Some(fs::read(&paths.bash_path).map_err(|err| {
                    format!("failed to read {}: {err}", paths.bash_path.display())
                })?)
            } else {
                None
            };
            let owns_bash = previous_bash.is_some() && !paths.bash_path_is_unmanaged();
            let path_managed = read_existing_path_managed(paths);
            let mut restored_path: Option<UserPathValue> = None;

            if path_managed {
                let bin_dir_str = paths.bin_dir.to_string_lossy();
                let user_path = env.read_user_path()?;
                let (updated_path, removed) =
                    windows_path_remove_dir(&user_path.value, &bin_dir_str);
                if removed {
                    let updated_entry = UserPathValue {
                        value: updated_path,
                        kind: user_path.kind,
                    };
                    env.write_user_path(&updated_entry)?;
                    restored_path = Some(user_path);
                }
            }

            // `gitlane.cmd` goes last: it is what marks the launcher as installed,
            // so a failure before that point can be retried.
            let removed = if owns_bash {
                remove_launcher_file(&paths.bash_path)
            } else {
                Ok(())
            }
            .and_then(|()| remove_launcher_file(&paths.shim_path));
            if let Err(err) = removed {
                if owns_bash {
                    restore_file(paths, &paths.bash_path, previous_bash.as_deref());
                }
                if let Some(original_path) = restored_path.as_ref() {
                    let _ = env.write_user_path(original_path);
                }
                return Err(err);
            }

            if restored_path.is_some() {
                env.broadcast_environment_change();
            }

            inspect_status(paths, env)
        }
    }
}

fn inspect_status(paths: &WindowsPaths, env: &dyn WindowsEnv) -> Result<CliLauncherStatus, String> {
    let bin_dir_str = paths.bin_dir.to_string_lossy();
    let user_path = env.read_user_path()?;
    let proc_path = env.process_path();
    let on_path = windows_path_contains_dir(&user_path.value, &bin_dir_str)
        || windows_path_contains_dir(&proc_path, &bin_dir_str);

    let mut usable = false;
    let state = match fs::symlink_metadata(&paths.shim_path) {
        Err(_) => CliLauncherState::NotInstalled,
        Ok(meta) => {
            if !meta.file_type().is_file() {
                CliLauncherState::Conflict
            } else {
                match read_shim_header(&paths.shim_path) {
                    Ok(content) => match inspect_shim(&content, paths.profile.windows_marker()) {
                        ShimInspection::Unmanaged => CliLauncherState::Conflict,
                        ShimInspection::Owned {
                            target: Some(recorded),
                            ..
                        } if recorded.eq_ignore_ascii_case(&paths.target_exe) => {
                            let (batch_current, bash_current) = paths.shims_are_current();
                            // Earlier versions wrote a non-ASCII path cmd.exe misreads.
                            usable = batch_current || paths.target_exe.is_ascii();
                            if batch_current && bash_current {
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

    let command = paths
        .profile
        .windows_command_name()
        .trim_end_matches(".cmd")
        .to_owned();
    let shadowed_by = (usable && on_path)
        .then(|| {
            find_windows_shadowing_executable(
                &proc_path,
                &user_path.value,
                &paths.bin_dir,
                &command,
            )
        })
        .flatten();

    Ok(CliLauncherStatus {
        state,
        command,
        usable,
        path: paths.shim_path.to_string_lossy().into_owned(),
        target: paths.target_exe.clone(),
        on_path,
        // Never emit `setx PATH "%PATH%;..."` — `%PATH%` merges System and User
        // PATH and can duplicate system entries or truncate user PATH. Instead,
        // the UI offers a Repair action backed by `install()`.
        path_hint: None,
        shadowed_by,
    })
}

fn find_windows_shadowing_executable(
    proc_path: &str,
    user_path: &str,
    bin_dir: &Path,
    cmd_stem: &str,
) -> Option<String> {
    let bin_dir_str = bin_dir.to_string_lossy();
    for path_env in [proc_path, user_path] {
        for raw_entry in path_env.split(';') {
            let entry = raw_entry.trim().trim_matches('"');
            if entry.is_empty() {
                continue;
            }
            if windows_path_contains_dir(entry, &bin_dir_str) {
                for ext in [".com", ".exe", ".bat"] {
                    let higher_prio = Path::new(entry).join(format!("{cmd_stem}{ext}"));
                    if higher_prio.is_file() {
                        return Some(higher_prio.to_string_lossy().into_owned());
                    }
                }
                return None;
            }
            for ext in [".com", ".exe", ".bat", ".cmd"] {
                let candidate = Path::new(entry).join(format!("{cmd_stem}{ext}"));
                if candidate.is_file() {
                    return Some(candidate.to_string_lossy().into_owned());
                }
            }
        }
    }
    None
}
