//! Windows implementation of the `gitlane.cmd` command-line launcher and
//! ownership-tracked `HKCU\Environment\Path` management.

#[cfg(target_os = "windows")]
mod registry;
#[cfg(test)]
mod tests;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use super::shim::{
    LauncherProfile, ShimInspection, inspect_shim, read_shim_header, render_windows_shim,
    windows_path_add_dir, windows_path_contains_dir, windows_path_remove_dir,
};
use super::{CliLauncherState, CliLauncherStatus};

#[cfg(target_os = "windows")]
const DEV_DIR_ENV: &str = "GITLANE_CLI_LAUNCHER_DIR";

struct WindowsPaths {
    profile: LauncherProfile,
    bin_dir: PathBuf,
    shim_path: PathBuf,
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

        let bin_dir = if profile == LauncherProfile::Dev
            && let Some(raw) = std::env::var_os(DEV_DIR_ENV)
            && !raw.is_empty()
        {
            let override_dir = PathBuf::from(raw);
            if override_dir.is_absolute() {
                override_dir
            } else {
                default_bin_dir(profile)?
            }
        } else {
            default_bin_dir(profile)?
        };

        let shim_path = bin_dir.join(profile.windows_command_name());
        Ok(Self {
            profile,
            bin_dir,
            shim_path,
            target_exe,
        })
    }
}

#[cfg(target_os = "windows")]
fn default_bin_dir(profile: LauncherProfile) -> Result<PathBuf, String> {
    let local_app_data = std::env::var_os("LOCALAPPDATA")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "LOCALAPPDATA environment variable is not set".to_owned())?;
    Ok(local_app_data
        .join("GitLane")
        .join(profile.windows_bin_dir_name()))
}

trait WindowsEnv {
    fn read_user_path(&self) -> Result<String, String>;
    fn write_user_path(&self, value: &str) -> Result<(), String>;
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
    let previously_managed = read_existing_path_managed(paths);

    let bin_dir_str = paths.bin_dir.to_string_lossy();
    let user_path = env.read_user_path()?;
    let (updated_path, added_now) = windows_path_add_dir(&user_path, &bin_dir_str);

    let path_managed = previously_managed || added_now;
    let content = render_windows_shim(&paths.target_exe, paths.profile, path_managed)?;

    fs::create_dir_all(&paths.bin_dir)
        .map_err(|err| format!("failed to create {}: {err}", paths.bin_dir.display()))?;
    write_file_atomic(&paths.bin_dir, &paths.shim_path, content.as_bytes())?;

    if added_now {
        if let Err(err) = env.write_user_path(&updated_path) {
            rollback_shim(paths, previous_shim.as_deref());
            return Err(err);
        }
        env.broadcast_environment_change();
    }

    inspect_status(paths, env)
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

fn rollback_shim(paths: &WindowsPaths, previous_shim: Option<&[u8]>) {
    match previous_shim {
        Some(bytes) => {
            let _ = write_file_atomic(&paths.bin_dir, &paths.shim_path, bytes);
        }
        None => {
            let _ = fs::remove_file(&paths.shim_path);
        }
    }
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
            let path_managed = read_existing_path_managed(paths);
            let mut restored_path: Option<String> = None;

            if path_managed {
                let bin_dir_str = paths.bin_dir.to_string_lossy();
                let user_path = env.read_user_path()?;
                let (updated_path, removed) = windows_path_remove_dir(&user_path, &bin_dir_str);
                if removed {
                    env.write_user_path(&updated_path)?;
                    restored_path = Some(user_path);
                }
            }

            if let Err(err) = fs::remove_file(&paths.shim_path) {
                if let Some(original_path) = restored_path.as_deref() {
                    let _ = env.write_user_path(original_path);
                }
                return Err(format!(
                    "failed to remove {}: {err}",
                    paths.shim_path.display()
                ));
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
    let on_path = windows_path_contains_dir(&user_path, &bin_dir_str)
        || windows_path_contains_dir(&proc_path, &bin_dir_str);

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
                            CliLauncherState::Installed
                        }
                        ShimInspection::Owned { .. } => CliLauncherState::NeedsUpdate,
                    },
                    Err(_) => CliLauncherState::Conflict,
                }
            }
        }
    };

    Ok(CliLauncherStatus {
        state,
        command: paths
            .profile
            .windows_command_name()
            .trim_end_matches(".cmd")
            .to_owned(),
        path: paths.shim_path.to_string_lossy().into_owned(),
        target: paths.target_exe.clone(),
        on_path,
        // Never emit `setx PATH "%PATH%;..."` — `%PATH%` merges System and User
        // PATH and can duplicate system entries or truncate user PATH. Instead,
        // the UI offers a Repair action backed by `install()`.
        path_hint: None,
    })
}

fn read_existing_path_managed(paths: &WindowsPaths) -> bool {
    let Ok(content) = read_shim_header(&paths.shim_path) else {
        return false;
    };
    matches!(
        inspect_shim(&content, paths.profile.windows_marker()),
        ShimInspection::Owned {
            path_managed: true,
            ..
        }
    )
}
