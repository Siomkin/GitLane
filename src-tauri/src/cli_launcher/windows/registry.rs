//! Win32 registry and environment broadcast adapter for `HKCU\Environment\Path`.

use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;

use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_MORE_DATA, ERROR_SUCCESS};
use windows_sys::Win32::System::Registry::{
    HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_EXPAND_SZ, REG_SZ, REG_VALUE_TYPE,
    RegCloseKey, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    HWND_BROADCAST, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_SETTINGCHANGE,
};

use super::{UserPathKind, UserPathValue, WindowsEnv};

/// Upper bound on retries when `HKCU\Environment\Path` grows concurrently
/// between the size query and data read (`ERROR_MORE_DATA`).
const MAX_REGISTRY_READ_ATTEMPTS: usize = 4;

pub(super) struct Win32Env;

impl WindowsEnv for Win32Env {
    fn read_user_path(&self) -> Result<UserPathValue, String> {
        read_user_path()
    }

    fn write_user_path(&self, value: &UserPathValue) -> Result<(), String> {
        write_user_path(value)
    }

    fn broadcast_environment_change(&self) {
        broadcast_environment_change();
    }

    fn process_path(&self) -> String {
        std::env::var("PATH").unwrap_or_default()
    }
}

struct RegKey(HKEY);

impl Drop for RegKey {
    fn drop(&mut self) {
        // SAFETY: `self.0` is an owned registry handle opened by `RegOpenKeyExW`.
        unsafe {
            let _ = RegCloseKey(self.0);
        }
    }
}

fn to_wide_null(s: &str) -> Vec<u16> {
    OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn parse_value_kind(value_type: REG_VALUE_TYPE) -> Result<UserPathKind, String> {
    match value_type {
        REG_SZ => Ok(UserPathKind::String),
        REG_EXPAND_SZ => Ok(UserPathKind::ExpandString),
        other => Err(format!(
            "unexpected registry value type {other} for HKCU\\Environment\\Path"
        )),
    }
}

fn missing_user_path() -> UserPathValue {
    UserPathValue {
        value: String::new(),
        kind: UserPathKind::ExpandString,
    }
}

fn read_user_path() -> Result<UserPathValue, String> {
    let subkey = to_wide_null("Environment");
    let value_name = to_wide_null("Path");
    let mut hkey: HKEY = std::ptr::null_mut();

    // SAFETY: `subkey` is NUL-terminated UTF-16; `hkey` receives an owned handle
    // closed automatically by `RegKey::drop`.
    let status =
        unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut hkey) };
    if status == ERROR_FILE_NOT_FOUND {
        return Ok(missing_user_path());
    }
    if status != ERROR_SUCCESS {
        return Err(format!(
            "failed to open HKCU\\Environment for reading (code {status})"
        ));
    }
    let key = RegKey(hkey);

    for _ in 0..MAX_REGISTRY_READ_ATTEMPTS {
        let mut value_type: REG_VALUE_TYPE = 0;
        let mut byte_len: u32 = 0;
        // SAFETY: Querying required buffer length with a null data pointer is safe
        // on a valid open registry handle.
        let query_len = unsafe {
            RegQueryValueExW(
                key.0,
                value_name.as_ptr(),
                std::ptr::null_mut(),
                &mut value_type,
                std::ptr::null_mut(),
                &mut byte_len,
            )
        };
        if query_len == ERROR_FILE_NOT_FOUND {
            return Ok(missing_user_path());
        }
        if query_len != ERROR_SUCCESS {
            return Err(format!(
                "failed to query HKCU\\Environment\\Path (code {query_len})"
            ));
        }
        let kind = parse_value_kind(value_type)?;
        if byte_len == 0 {
            return Ok(UserPathValue {
                value: String::new(),
                kind,
            });
        }

        let u16_len = usize::try_from(byte_len).unwrap_or(0).div_ceil(2);
        let mut buf = vec![0u16; u16_len];
        // SAFETY: `buf` holds at least `byte_len` bytes; `key.0` is valid.
        let query_val = unsafe {
            RegQueryValueExW(
                key.0,
                value_name.as_ptr(),
                std::ptr::null_mut(),
                &mut value_type,
                buf.as_mut_ptr().cast(),
                &mut byte_len,
            )
        };
        if query_val == ERROR_FILE_NOT_FOUND {
            return Ok(missing_user_path());
        }
        if query_val == ERROR_MORE_DATA {
            continue;
        }
        if query_val != ERROR_SUCCESS {
            return Err(format!(
                "failed to read HKCU\\Environment\\Path (code {query_val})"
            ));
        }
        let kind = parse_value_kind(value_type)?;

        let actual_u16s = usize::try_from(byte_len).unwrap_or(0) / 2;
        buf.truncate(actual_u16s);
        while buf.last() == Some(&0) {
            buf.pop();
        }
        return Ok(UserPathValue {
            value: String::from_utf16_lossy(&buf),
            kind,
        });
    }

    Err("HKCU\\Environment\\Path changed concurrently while reading".to_owned())
}

fn write_user_path(entry: &UserPathValue) -> Result<(), String> {
    let subkey = to_wide_null("Environment");
    let value_name = to_wide_null("Path");
    let wide = to_wide_null(&entry.value);
    let byte_len = u32::try_from(wide.len().saturating_mul(2))
        .map_err(|_| "PATH value exceeds Windows registry limit".to_owned())?;
    let value_type = match entry.kind {
        UserPathKind::String => REG_SZ,
        UserPathKind::ExpandString => REG_EXPAND_SZ,
    };
    let mut hkey: HKEY = std::ptr::null_mut();

    // SAFETY: `subkey` is NUL-terminated UTF-16; `hkey` is closed by `RegKey::drop`.
    let open_status =
        unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_WRITE, &mut hkey) };
    if open_status != ERROR_SUCCESS {
        return Err(format!(
            "failed to open HKCU\\Environment for writing (code {open_status})"
        ));
    }
    let key = RegKey(hkey);

    // SAFETY: `wide` is NUL-terminated UTF-16 of length `byte_len` bytes.
    let set_status = unsafe {
        RegSetValueExW(
            key.0,
            value_name.as_ptr(),
            0,
            value_type,
            wide.as_ptr().cast(),
            byte_len,
        )
    };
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
