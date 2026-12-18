//! Pure shim generation, literal shell escaping, ownership-marker inspection,
//! and PATH-segment helpers for the `gitlane` command-line launcher.
//!
//! Kept platform-independent so Linux PR CI exercises macOS, Linux, and Windows
//! shim generation, escaping, and conflict/update logic under `cargo test`.

#[cfg(any(unix, test))]
use std::path::Path;

#[cfg(any(unix, test))]
pub(crate) const POSIX_MARKER_RELEASE: &str = "# gitlane-cli-launcher";
#[cfg(any(unix, test))]
pub(crate) const POSIX_MARKER_DEV: &str = "# gitlane-cli-launcher-dev";
#[cfg(any(target_os = "windows", test))]
pub(crate) const WINDOWS_MARKER_RELEASE: &str = "REM gitlane-cli-launcher";
#[cfg(any(target_os = "windows", test))]
pub(crate) const WINDOWS_MARKER_DEV: &str = "REM gitlane-cli-launcher-dev";

const POSIX_TARGET_PREFIX: &str = "# target: ";
const WINDOWS_TARGET_PREFIX: &str = "REM target: ";
const WINDOWS_PATH_MANAGED_PREFIX: &str = "REM path-managed: ";

/// Build-channel profile isolating debug builds (`gitlane-dev`) from release
/// builds (`gitlane`) so development verification can never overwrite or delete
/// a production launcher.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LauncherProfile {
    Release,
    Dev,
}

impl LauncherProfile {
    pub(crate) const fn current() -> Self {
        if cfg!(debug_assertions) {
            Self::Dev
        } else {
            Self::Release
        }
    }

    #[cfg(unix)]
    pub(crate) const fn unix_command_name(self) -> &'static str {
        match self {
            Self::Release => "gitlane",
            Self::Dev => "gitlane-dev",
        }
    }

    #[cfg(any(unix, test))]
    pub(crate) const fn posix_marker(self) -> &'static str {
        match self {
            Self::Release => POSIX_MARKER_RELEASE,
            Self::Dev => POSIX_MARKER_DEV,
        }
    }

    #[cfg(any(target_os = "windows", test))]
    pub(crate) const fn windows_command_name(self) -> &'static str {
        match self {
            Self::Release => "gitlane.cmd",
            Self::Dev => "gitlane-dev.cmd",
        }
    }

    #[cfg(target_os = "windows")]
    pub(crate) const fn windows_bin_dir_name(self) -> &'static str {
        match self {
            Self::Release => "bin",
            Self::Dev => "bin-dev",
        }
    }

    #[cfg(any(target_os = "windows", test))]
    pub(crate) const fn windows_marker(self) -> &'static str {
        match self {
            Self::Release => WINDOWS_MARKER_RELEASE,
            Self::Dev => WINDOWS_MARKER_DEV,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ShimInspection {
    Owned {
        target: Option<String>,
        path_managed: bool,
    },
    Unmanaged,
}

/// Escape an arbitrary string as a single-quoted POSIX shell literal (`'` ->
/// `'\''`), rejecting control characters that would break a single-line script.
#[cfg(any(unix, test))]
pub(crate) fn escape_posix_single_quoted(value: &str) -> Result<String, String> {
    if value.contains(['\0', '\r', '\n']) {
        return Err("path contains unsupported control characters".to_owned());
    }
    let mut out = String::with_capacity(value.len() + 2);
    out.push('\'');
    for ch in value.chars() {
        if ch == '\'' {
            out.push_str("'\\''");
        } else {
            out.push(ch);
        }
    }
    out.push('\'');
    Ok(out)
}

/// Escape an executable path for a double-quoted Windows batch invocation
/// (`setlocal DisableDelayedExpansion` prevents `!` expansion; `%` is doubled
/// to `%%`). Rejects control characters and embedded double quotes.
#[cfg(any(target_os = "windows", test))]
pub(crate) fn escape_windows_batch_quoted(value: &str) -> Result<String, String> {
    if value.contains(['\0', '\r', '\n', '"']) {
        return Err("path contains unsupported characters for Windows batch shim".to_owned());
    }
    Ok(value.replace('%', "%%"))
}

/// Render a POSIX `#!/bin/sh` launcher script that runs `--help`/`--version`
/// synchronously and launches normal invocations detached against the target
/// executable.
#[cfg(any(unix, test))]
pub(crate) fn render_posix_shim(
    target_exe: &str,
    profile: LauncherProfile,
) -> Result<String, String> {
    let escaped = escape_posix_single_quoted(target_exe)?;
    let encoded_target = serde_json::to_string(target_exe)
        .map_err(|err| format!("failed to encode target metadata: {err}"))?;
    let marker = profile.posix_marker();
    Ok(format!(
        "#!/bin/sh\n\
         {marker}\n\
         {POSIX_TARGET_PREFIX}{encoded_target}\n\
         for arg in \"$@\"; do\n\
         \x20\x20case \"$arg\" in\n\
         \x20\x20\x20\x20--) break ;;\n\
         \x20\x20\x20\x20-h|--help|-V|--version) exec {escaped} \"$@\" ;;\n\
         \x20\x20esac\n\
         done\n\
         nohup {escaped} \"$@\" >/dev/null 2>&1 &\n"
    ))
}

/// Render a Windows `gitlane.cmd` batch shim with `DisableDelayedExpansion`,
/// JSON-encoded target metadata, and `REM path-managed` ownership tracking.
#[cfg(any(target_os = "windows", test))]
pub(crate) fn render_windows_shim(
    target_exe: &str,
    profile: LauncherProfile,
    path_managed: bool,
) -> Result<String, String> {
    let escaped = escape_windows_batch_quoted(target_exe)?;
    let encoded_target = serde_json::to_string(target_exe)
        .map_err(|err| format!("failed to encode target metadata: {err}"))?;
    let marker = profile.windows_marker();
    let managed_str = if path_managed { "true" } else { "false" };
    Ok(format!(
        "@echo off\r\n\
         setlocal DisableDelayedExpansion\r\n\
         {marker}\r\n\
         {WINDOWS_TARGET_PREFIX}{encoded_target}\r\n\
         {WINDOWS_PATH_MANAGED_PREFIX}{managed_str}\r\n\
         for %%A in (%*) do (\r\n\
         \x20\x20if \"%%~A\"==\"--\" goto :launch\r\n\
         \x20\x20if \"%%~A\"==\"-h\" goto :sync\r\n\
         \x20\x20if \"%%~A\"==\"--help\" goto :sync\r\n\
         \x20\x20if \"%%~A\"==\"-V\" goto :sync\r\n\
         \x20\x20if \"%%~A\"==\"--version\" goto :sync\r\n\
         )\r\n\
         :launch\r\n\
         start \"\" \"{escaped}\" %*\r\n\
         exit /b 0\r\n\
         :sync\r\n\
         \"{escaped}\" %*\r\n\
         exit /b %ERRORLEVEL%\r\n"
    ))
}

/// Inspect an existing file to determine whether it carries the expected
/// GitLane ownership marker and extract its metadata.
pub(crate) fn inspect_shim(content: &str, expected_marker: &str) -> ShimInspection {
    let header: Vec<&str> = content
        .lines()
        .take(6)
        .map(|line| line.trim_end_matches('\r'))
        .collect();
    if !header.contains(&expected_marker) {
        return ShimInspection::Unmanaged;
    }

    let mut target = None;
    let mut path_managed = false;
    for line in &header {
        if let Some(raw) = line
            .strip_prefix(POSIX_TARGET_PREFIX)
            .or_else(|| line.strip_prefix(WINDOWS_TARGET_PREFIX))
        {
            target = serde_json::from_str::<String>(raw.trim()).ok();
        } else if let Some(raw) = line.strip_prefix(WINDOWS_PATH_MANAGED_PREFIX) {
            path_managed = raw.trim() == "true";
        }
    }
    ShimInspection::Owned {
        target,
        path_managed,
    }
}

/// Build a copyable POSIX `export PATH=...` hint for `dir`, using `$HOME` only
/// for the canonical `~/.local/bin` directory and single-quote escaping any
/// other path.
#[cfg(any(unix, test))]
pub(crate) fn format_posix_path_hint(dir: &Path, home: Option<&Path>) -> Option<String> {
    if let Some(home_dir) = home
        && dir == home_dir.join(".local").join("bin")
    {
        return Some("export PATH=\"$HOME/.local/bin:$PATH\"".to_owned());
    }
    let dir_str = dir.to_str()?;
    let escaped = escape_posix_single_quoted(dir_str).ok()?;
    Some(format!("export PATH={escaped}:\"$PATH\""))
}

/// Return `true` when `dir` appears in a colon-separated Unix `PATH` string.
#[cfg(any(unix, test))]
pub(crate) fn unix_path_contains_dir(path_env: &str, dir: &Path) -> bool {
    let dir_str = dir.to_string_lossy();
    let normalized = trim_trailing_sep(dir_str.as_ref(), '/');
    path_env
        .split(':')
        .any(|entry| !entry.is_empty() && trim_trailing_sep(entry, '/') == normalized)
}

/// Return `true` when `dir` appears in a semicolon-separated Windows `PATH`
/// string (case-insensitive, ignoring trailing backslashes).
#[cfg(any(target_os = "windows", test))]
pub(crate) fn windows_path_contains_dir(path_env: &str, dir: &str) -> bool {
    let needle = normalize_windows_path_segment(dir);
    path_env
        .split(';')
        .any(|entry| !entry.trim().is_empty() && normalize_windows_path_segment(entry) == needle)
}

/// Append `dir` to a semicolon-separated Windows `PATH` string if not already
/// present. Returns `(new_path, added)`.
#[cfg(any(target_os = "windows", test))]
pub(crate) fn windows_path_add_dir(path_env: &str, dir: &str) -> (String, bool) {
    if windows_path_contains_dir(path_env, dir) {
        return (path_env.to_owned(), false);
    }
    let trimmed = path_env.trim_end_matches(';');
    if trimmed.is_empty() {
        (dir.to_owned(), true)
    } else {
        (format!("{trimmed};{dir}"), true)
    }
}

/// Remove `dir` from a semicolon-separated Windows `PATH` string (case-
/// insensitive), preserving all unrelated entries in order. Returns
/// `(new_path, removed)`.
#[cfg(any(target_os = "windows", test))]
pub(crate) fn windows_path_remove_dir(path_env: &str, dir: &str) -> (String, bool) {
    let needle = normalize_windows_path_segment(dir);
    let mut removed = false;
    let kept: Vec<&str> = path_env
        .split(';')
        .filter(|entry| {
            if !entry.trim().is_empty() && normalize_windows_path_segment(entry) == needle {
                removed = true;
                false
            } else {
                true
            }
        })
        .collect();
    (kept.join(";"), removed)
}

#[cfg(any(unix, test))]
fn trim_trailing_sep(path: &str, sep: char) -> &str {
    if path.len() > 1 {
        path.trim_end_matches(sep)
    } else {
        path
    }
}

#[cfg(any(target_os = "windows", test))]
fn normalize_windows_path_segment(segment: &str) -> String {
    let trimmed = segment.trim().trim_matches('"');
    let without_trailing = if trimmed.len() > 3 {
        trimmed.trim_end_matches(['\\', '/'])
    } else {
        trimmed
    };
    without_trailing.to_ascii_lowercase()
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::{
        LauncherProfile, ShimInspection, escape_posix_single_quoted, escape_windows_batch_quoted,
        format_posix_path_hint, inspect_shim, render_posix_shim, render_windows_shim,
        unix_path_contains_dir, windows_path_add_dir, windows_path_contains_dir,
        windows_path_remove_dir,
    };

    #[test]
    fn posix_shim_escapes_special_characters_and_roundtrips_metadata() {
        let tricky = "/Applications/GitLane's $HOME `id` \"App\"/Contents/MacOS/GitLane";
        let shim = render_posix_shim(tricky, LauncherProfile::Release)
            .expect("render POSIX shim with special characters");

        let expected_escaped =
            "'/Applications/GitLane'\\''s $HOME `id` \"App\"/Contents/MacOS/GitLane'";
        assert!(
            shim.contains(&format!("exec {expected_escaped} \"$@\"")),
            "POSIX shim must single-quote escape executable for sync exec"
        );
        assert!(
            shim.contains(&format!(
                "nohup {expected_escaped} \"$@\" >/dev/null 2>&1 &"
            )),
            "POSIX shim must single-quote escape executable for detached launch"
        );
        assert!(
            shim.contains("--) break ;;"),
            "POSIX shim must stop scanning flags at `--` so `-- -h` stays a path"
        );

        assert_eq!(
            inspect_shim(&shim, LauncherProfile::Release.posix_marker()),
            ShimInspection::Owned {
                target: Some(tricky.to_owned()),
                path_managed: false,
            },
            "release marker must inspect as owned with exact decoded target"
        );
        assert_eq!(
            inspect_shim(&shim, LauncherProfile::Dev.posix_marker()),
            ShimInspection::Unmanaged,
            "debug profile must treat a release-owned POSIX shim as unmanaged"
        );
    }

    #[test]
    fn posix_escaping_rejects_control_characters() {
        assert!(
            escape_posix_single_quoted("/tmp/bad\npath").is_err(),
            "newlines must be rejected in POSIX paths"
        );
        assert!(
            escape_posix_single_quoted("/tmp/bad\0path").is_err(),
            "NUL bytes must be rejected in POSIX paths"
        );
    }

    #[test]
    fn windows_shim_escapes_percent_disables_delayed_expansion_and_tracks_path_ownership() {
        let tricky = r"C:\Users\Alice & Bob\AppData\Local\%TEMP%\!VAR!(x)\GitLane.exe";
        let shim = render_windows_shim(tricky, LauncherProfile::Release, true)
            .expect("render Windows shim with special characters");

        assert!(
            shim.contains("setlocal DisableDelayedExpansion"),
            "Windows shim must disable delayed expansion so `!VAR!` never expands"
        );
        assert!(
            shim.contains(r#""C:\Users\Alice & Bob\AppData\Local\%%TEMP%%\!VAR!(x)\GitLane.exe""#),
            "Windows shim must double `%` inside double quotes"
        );
        assert_eq!(
            inspect_shim(&shim, LauncherProfile::Release.windows_marker()),
            ShimInspection::Owned {
                target: Some(tricky.to_owned()),
                path_managed: true,
            },
            "release Windows shim must decode target and path_managed=true"
        );
        assert_eq!(
            inspect_shim(&shim, LauncherProfile::Dev.windows_marker()),
            ShimInspection::Unmanaged,
            "debug profile must treat a release-owned Windows shim as unmanaged"
        );
    }

    #[test]
    fn windows_escaping_rejects_quotes_and_newlines() {
        assert!(
            escape_windows_batch_quoted(r#"C:\bad"path\GitLane.exe"#).is_err(),
            "embedded double quotes must be rejected in Windows batch paths"
        );
        assert!(
            escape_windows_batch_quoted("C:\\bad\npath\\GitLane.exe").is_err(),
            "newlines must be rejected in Windows batch paths"
        );
    }

    #[test]
    fn format_posix_path_hint_uses_home_shorthand_or_single_quotes() {
        let home = Path::new("/Users/alice");
        assert_eq!(
            format_posix_path_hint(&home.join(".local/bin"), Some(home)).as_deref(),
            Some("export PATH=\"$HOME/.local/bin:$PATH\""),
            "canonical ~/.local/bin should use $HOME shorthand"
        );
        assert_eq!(
            format_posix_path_hint(Path::new("/opt/my 'bin' $dir"), Some(home)).as_deref(),
            Some("export PATH='/opt/my '\\''bin'\\'' $dir':\"$PATH\""),
            "custom directories must be single-quote escaped in pathHint"
        );
    }

    #[test]
    fn unix_and_windows_path_helpers_match_and_edit_cleanly() {
        assert!(
            unix_path_contains_dir(
                "/usr/bin:/Users/alice/.local/bin/:/bin",
                Path::new("/Users/alice/.local/bin")
            ),
            "Unix PATH check must ignore trailing slash"
        );
        assert!(
            !unix_path_contains_dir("/usr/bin:/bin", Path::new("/Users/alice/.local/bin")),
            "Unix PATH check must report missing directory"
        );

        let initial = r"C:\Windows\System32;C:\Tools\";
        let bin = r"C:\Users\alice\AppData\Local\GitLane\bin";
        let (added_path, added) = windows_path_add_dir(initial, bin);
        assert!(added, "adding absent directory should report added=true");
        assert!(
            windows_path_contains_dir(&added_path, r"c:\users\alice\appdata\local\gitlane\bin\"),
            "Windows PATH check must be case-insensitive and ignore trailing backslash"
        );

        let (idempotent_path, added_again) = windows_path_add_dir(&added_path, bin);
        assert!(!added_again, "re-adding existing directory must be a no-op");
        assert_eq!(
            idempotent_path, added_path,
            "existing Windows PATH must not be mutated on idempotent add"
        );

        let (removed_path, removed) = windows_path_remove_dir(&added_path, bin);
        assert!(
            removed,
            "removing present directory should report removed=true"
        );
        assert_eq!(
            removed_path, initial,
            "removing GitLane bin dir must preserve unrelated PATH segments in order"
        );
    }
}
