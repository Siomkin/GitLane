//! Windows implementation of the `gitlane.cmd` command-line launcher and
//! ownership-tracked `HKCU\Environment\Path` management.

use std::ffi::OsStr;
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};

use windows_sys::Win32::Foundation::ERROR_SUCCESS;
use windows_sys::Win32::System::Registry::{
    HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_EXPAND_SZ, REG_SZ, REG_VALUE_TYPE,
    RegCloseKey, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    HWND_BROADCAST, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_SETTINGCHANGE,
};

use super::shim::{
    LauncherProfile, ShimInspection, inspect_shim, render_windows_shim, windows_path_add_dir,
    windows_path_contains_dir, windows_path_remove_dir,
};
use super::{CliLauncherState, CliLauncherStatus};

const DEV_DIR_ENV: &str = "GITLANE_CLI_LAUNCHER_DIR";

struct WindowsPaths {
    profile: LauncherProfile,
    bin_dir: PathBuf,
    shim_path: PathBuf,
    target_exe: String,
}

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

fn default_bin_dir(profile: LauncherProfile) -> Result<PathBuf, String> {
    let local_app_data = std::env::var_os("LOCALAPPDATA")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "LOCALAPPDATA environment variable is not set".to_owned())?;
    Ok(local_app_data
        .join("GitLane")
        .join(profile.windows_bin_dir_name()))
}

pub(super) fn status() -> Result<CliLauncherStatus, String> {
    let paths = WindowsPaths::resolve()?;
    Ok(inspect_status(&paths))
}

pub(super) fn install() -> Result<CliLauncherStatus, String> {
    let paths = WindowsPaths::resolve()?;
    let current = inspect_status(&paths);
    if current.state == CliLauncherState::Conflict {
        return Err(format!(
            "Refusing to overwrite unmanaged file at {}",
            current.path
        ));
    }

    let previously_managed = read_existing_path_managed(&paths);
    fs::create_dir_all(&paths.bin_dir)
        .map_err(|err| format!("failed to create {}: {err}", paths.bin_dir.display()))?;

    let bin_dir_str = paths.bin_dir.to_string_lossy();
    let user_path = read_user_path().unwrap_or_default();
    let (updated_path, added_now) = windows_path_add_dir(&user_path, &bin_dir_str);
    if added_now {
        write_user_path(&updated_path)?;
        broadcast_environment_change();
    }

    let path_managed = previously_managed || added_now;
    let content = render_windows_shim(&paths.target_exe, paths.profile, path_managed)?;
    fs::write(&paths.shim_path, content.as_bytes())
        .map_err(|err| format!("failed to write {}: {err}", paths.shim_path.display()))?;
    Ok(inspect_status(&paths))
}

pub(super) fn uninstall() -> Result<CliLauncherStatus, String> {
    let paths = WindowsPaths::resolve()?;
    let current = inspect_status(&paths);
    match current.state {
        CliLauncherState::NotInstalled => Ok(current),
        CliLauncherState::Conflict => Err(format!(
            "Refusing to remove unmanaged file at {}",
            current.path
        )),
        CliLauncherState::Installed | CliLauncherState::NeedsUpdate => {
            let path_managed = read_existing_path_managed(&paths);
            fs::remove_file(&paths.shim_path)
                .map_err(|err| format!("failed to remove {}: {err}", paths.shim_path.display()))?;
            if path_managed {
                let bin_dir_str = paths.bin_dir.to_string_lossy();
                let user_path = read_user_path().unwrap_or_default();
                let (updated_path, removed) = windows_path_remove_dir(&user_path, &bin_dir_str);
                if removed {
                    write_user_path(&updated_path)?;
                    broadcast_environment_change();
                }
            }
            Ok(inspect_status(&paths))
        }
    }
}

fn inspect_status(paths: &WindowsPaths) -> CliLauncherStatus {
    let bin_dir_str = paths.bin_dir.to_string_lossy();
    let user_path = read_user_path().unwrap_or_default();
    let proc_path = std::env::var("PATH").unwrap_or_default();
    let on_path = windows_path_contains_dir(&user_path, &bin_dir_str)
        || windows_path_contains_dir(&proc_path, &bin_dir_str);
    let path_hint = (!on_path).then(|| format!("setx PATH \"%PATH%;{bin_dir_str}\""));

    let state = match fs::symlink_metadata(&paths.shim_path) {
        Err(_) => CliLauncherState::NotInstalled,
        Ok(meta) => {
            if !meta.file_type().is_file() {
                CliLauncherState::Conflict
            } else {
                match fs::read_to_string(&paths.shim_path) {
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

    CliLauncherStatus {
        state,
        command: paths
            .profile
            .windows_command_name()
            .trim_end_matches(".cmd")
            .to_owned(),
        path: paths.shim_path.to_string_lossy().into_owned(),
        target: paths.target_exe.clone(),
        on_path,
        path_hint,
    }
}

fn read_existing_path_managed(paths: &WindowsPaths) -> bool {
    let Ok(content) = fs::read_to_string(&paths.shim_path) else {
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

fn to_wide_null(s: &str) -> Vec<u16> {
    OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn read_user_path() -> Result<String, String> {
    let subkey = to_wide_null("Environment");
    let value_name = to_wide_null("Path");
    let mut hkey: HKEY = std::ptr::null_mut();

    // SAFETY: `subkey` is NUL-terminated UTF-16; `hkey` receives an owned handle
    // closed before returning.
    let status =
        unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut hkey) };
    if status != ERROR_SUCCESS {
        return Ok(String::new());
    }

    let mut value_type: REG_VALUE_TYPE = 0;
    let mut byte_len: u32 = 0;
    // SAFETY: Querying required buffer length with a null data pointer is safe
    // on a valid open registry handle.
    let query_len = unsafe {
        RegQueryValueExW(
            hkey,
            value_name.as_ptr(),
            std::ptr::null_mut(),
            &mut value_type,
            std::ptr::null_mut(),
            &mut byte_len,
        )
    };
    if query_len != ERROR_SUCCESS || byte_len == 0 || !matches!(value_type, REG_SZ | REG_EXPAND_SZ)
    {
        // SAFETY: `hkey` was opened by `RegOpenKeyExW` above.
        unsafe {
            let _ = RegCloseKey(hkey);
        }
        return Ok(String::new());
    }

    let u16_len = usize::try_from(byte_len).unwrap_or(0).div_ceil(2);
    let mut buf = vec![0u16; u16_len];
    // SAFETY: `buf` holds at least `byte_len` bytes; `hkey` is valid.
    let query_val = unsafe {
        RegQueryValueExW(
            hkey,
            value_name.as_ptr(),
            std::ptr::null_mut(),
            &mut value_type,
            buf.as_mut_ptr().cast(),
            &mut byte_len,
        )
    };
    // SAFETY: `hkey` was opened by `RegOpenKeyExW` above.
    unsafe {
        let _ = RegCloseKey(hkey);
    }
    if query_val != ERROR_SUCCESS {
        return Ok(String::new());
    }

    while buf.last() == Some(&0) {
        buf.pop();
    }
    Ok(String::from_utf16_lossy(&buf))
}

fn write_user_path(value: &str) -> Result<(), String> {
    let subkey = to_wide_null("Environment");
    let value_name = to_wide_null("Path");
    let wide = to_wide_null(value);
    let byte_len = u32::try_from(wide.len().saturating_mul(2))
        .map_err(|_| "PATH value exceeds Windows registry limit".to_owned())?;
    let mut hkey: HKEY = std::ptr::null_mut();

    // SAFETY: `subkey` is NUL-terminated UTF-16; `hkey` is closed before return.
    let open_status =
        unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_WRITE, &mut hkey) };
    if open_status != ERROR_SUCCESS {
        return Err(format!(
            "failed to open HKCU\\Environment for writing (code {open_status})"
        ));
    }

    // SAFETY: `wide` is NUL-terminated UTF-16 of length `byte_len` bytes.
    let set_status = unsafe {
        RegSetValueExW(
            hkey,
            value_name.as_ptr(),
            0,
            REG_EXPAND_SZ,
            wide.as_ptr().cast(),
            byte_len,
        )
    };
    // SAFETY: `hkey` was opened by `RegOpenKeyExW` above.
    unsafe {
        let _ = RegCloseKey(hkey);
    }
    if set_status != ERROR_SUCCESS {
        return Err(format!(
            "failed to update HKCU\\Environment\\Path (code {set_status})"
        ));
    }
    Ok(())
}

fn broadcast_environment_change() {
    let env_name = to_wide_null("Environment");
    let mut result: usize = 0;
    // SAFETY: `env_name` is a valid NUL-terminated UTF-16 string passed as the
    // `WM_SETTINGCHANGE` lParam for the duration of the synchronous timeout call.
    unsafe {
        let _ = SendMessageTimeoutW(
            HWND_BROADCAST,
            WM_SETTINGCHANGE,
            0,
            env_name.as_ptr().addr().cast_signed(),
            SMTO_ABORTIFHUNG,
            2_000,
            &mut result,
        );
    }
}
