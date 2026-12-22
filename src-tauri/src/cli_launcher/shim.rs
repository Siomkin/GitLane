//! Pure shim generation, literal shell escaping, ownership-marker inspection,
//! and PATH-segment helpers for the `gitlane` command-line launcher.
//!
//! Kept platform-independent so Linux PR CI exercises macOS, Linux, and Windows
//! shim generation, escaping, and conflict/update logic under `cargo test`.

use std::fs::File;
use std::io::Read;
use std::path::Path;

/// Maximum bytes read from a candidate launcher file when checking for
/// GitLane's ownership header. Keeps status checks bounded even if a large
/// unmanaged binary occupies the target path.
pub(crate) const MAX_SHIM_HEADER_BYTES: u64 = 4 * 1024;

pub(crate) const POSIX_MARKER_RELEASE: &str = "# gitlane-cli-launcher";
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

    pub(crate) const fn unix_command_name(self) -> &'static str {
        match self {
            Self::Release => "gitlane",
            Self::Dev => "gitlane-dev",
        }
    }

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

/// How the batch shim spells the executable: `(setup lines, quoted-string body)`.
///
/// cmd.exe reads a batch file in the console's code page, so a non-ASCII path
/// cannot simply be written out. One under `%LOCALAPPDATA%` (the default install,
/// where the user name is the usual cause) goes through that variable. Any other
/// is read into a variable while the console is switched to UTF-8, and the
/// console's own code page is restored before GitLane starts.
#[cfg(any(target_os = "windows", test))]
fn windows_batch_target(
    target_exe: &str,
    local_app_data: &str,
) -> Result<(String, String), String> {
    let escaped = escape_windows_batch_quoted(target_exe)?;
    if target_exe.is_ascii() {
        return Ok((String::new(), escaped));
    }
    // Windows reports the executable's path in the case it was launched with.
    let base = local_app_data.trim_end_matches('\\');
    if let Some((prefix, rest)) = target_exe.split_at_checked(base.len())
        && prefix.to_lowercase() == base.to_lowercase()
        && rest.starts_with('\\')
        && rest.is_ascii()
    {
        let rest = escape_windows_batch_quoted(rest)?;
        return Ok((String::new(), format!("%LOCALAPPDATA%{rest}")));
    }
    let setup = format!(
        "for /f \"tokens=2 delims=:.\" %%c in ('chcp') do set \"GITLANE_CP=%%c\"\r\n\
         chcp 65001 >nul\r\n\
         set \"GITLANE_EXE={escaped}\"\r\n\
         chcp %GITLANE_CP% >nul\r\n"
    );
    Ok((setup, "%GITLANE_EXE%".to_owned()))
}

/// Render a POSIX `#!/bin/sh` launcher script that runs `--help`/`--version`
/// synchronously and launches normal invocations detached against the target
/// executable.
///
/// The app is in its own process group before the script returns: a caller that
/// stops its group as soon as the command finishes would otherwise reach GitLane
/// while it is still loading. `setsid` is absent on macOS, where `set -m` does
/// the same; `dash` on Linux ignores `set -m` without a terminal.
pub(crate) fn render_posix_shim(
    target_exe: &str,
    profile: LauncherProfile,
) -> Result<String, String> {
    let escaped = escape_posix_single_quoted(target_exe)?;
    let encoded_target = serde_json::to_string(target_exe)
        .map_err(|err| format!("failed to encode target metadata: {err}"))?;
    let marker = profile.posix_marker();
    let cmd = profile.unix_command_name();
    Ok(format!(
        "#!/bin/sh\n\
         {marker}\n\
         {POSIX_TARGET_PREFIX}{encoded_target}\n\
         if [ ! -x {escaped} ]; then\n\
         \x20\x20printf '%s: executable not found at %s. Update the CLI launcher in GitLane Settings.\\n' '{cmd}' {escaped} >&2\n\
         \x20\x20exit 127\n\
         fi\n\
         for arg in \"$@\"; do\n\
         \x20\x20case \"$arg\" in\n\
         \x20\x20\x20\x20--) break ;;\n\
         \x20\x20\x20\x20-h|--help|-V|--version) exec {escaped} \"$@\" ;;\n\
         \x20\x20esac\n\
         done\n\
         if command -v setsid >/dev/null 2>&1; then\n\
         \x20\x20setsid sh -c 'nohup \"$0\" \"$@\" </dev/null >/dev/null 2>&1 &' {escaped} \"$@\"\n\
         else\n\
         \x20\x20set -m\n\
         \x20\x20nohup {escaped} \"$@\" </dev/null >/dev/null 2>&1 &\n\
         fi\n"
    ))
}

/// Render a Windows `gitlane.cmd` batch shim with `DisableDelayedExpansion`,
/// JSON-encoded target metadata, and `REM path-managed` ownership tracking.
#[cfg(any(target_os = "windows", test))]
pub(crate) fn render_windows_shim(
    target_exe: &str,
    local_app_data: &str,
    profile: LauncherProfile,
    path_managed: bool,
) -> Result<String, String> {
    let (setup, escaped) = windows_batch_target(target_exe, local_app_data)?;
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
         {setup}:check_args\r\n\
         if \"%~1\"==\"\" goto :check_empty\r\n\
         if \"%~1\"==\"--\" goto :launch\r\n\
         if \"%~1\"==\"-h\" goto :sync\r\n\
         if \"%~1\"==\"--help\" goto :sync\r\n\
         if \"%~1\"==\"-V\" goto :sync\r\n\
         if \"%~1\"==\"--version\" goto :sync\r\n\
         shift\r\n\
         goto :check_args\r\n\
         :check_empty\r\n\
         if [%1]==[] goto :launch\r\n\
         shift\r\n\
         goto :check_args\r\n\
         :launch\r\n\
         start \"\" \"{escaped}\" %*\r\n\
         exit /b 0\r\n\
         :sync\r\n\
         \"{escaped}\" %*\r\n\
         exit /b %ERRORLEVEL%\r\n"
    ))
}

/// Read at most [`MAX_SHIM_HEADER_BYTES`] from `path` as UTF-8 for ownership
/// inspection, avoiding loading large unmanaged binaries into memory.
pub(crate) fn read_shim_header(path: &Path) -> std::io::Result<String> {
    let file = File::open(path)?;
    let mut buf = Vec::new();
    file.take(MAX_SHIM_HEADER_BYTES).read_to_end(&mut buf)?;
    match std::str::from_utf8(&buf) {
        Ok(text) => Ok(text.to_owned()),
        // A valid UTF-8 script over the byte cap may end mid-codepoint.
        Err(err) if err.error_len().is_none() => {
            Ok(String::from_utf8_lossy(&buf[..err.valid_up_to()]).into_owned())
        }
        Err(err) => Err(std::io::Error::new(std::io::ErrorKind::InvalidData, err)),
    }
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
    use std::fs;
    use std::path::Path;
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::{
        LauncherProfile, MAX_SHIM_HEADER_BYTES, ShimInspection, escape_posix_single_quoted,
        escape_windows_batch_quoted, format_posix_path_hint, inspect_shim, read_shim_header,
        render_posix_shim, render_windows_shim, unix_path_contains_dir, windows_path_add_dir,
        windows_path_contains_dir, windows_path_remove_dir,
    };

    #[test]
    fn posix_shim_escapes_special_characters_and_roundtrips_metadata() {
        let tricky = "/Applications/GitLane's $HOME `id` \"App\"/Contents/MacOS/GitLane";
        let shim = render_posix_shim(tricky, LauncherProfile::Release)
            .expect("render POSIX shim with special characters");

        let expected_escaped =
            "'/Applications/GitLane'\\''s $HOME `id` \"App\"/Contents/MacOS/GitLane'";
        assert!(
            shim.contains(&format!("if [ ! -x {expected_escaped} ]; then")),
            "POSIX shim must verify target executable exists before background launch"
        );
        assert!(
            shim.contains(&format!(
                "printf '%s: executable not found at %s. Update the CLI launcher in GitLane Settings.\\n' 'gitlane' {expected_escaped} >&2"
            )),
            "POSIX shim must report missing executable literally without double-quote expansion"
        );
        assert!(
            shim.contains("exit 127"),
            "POSIX shim must exit 127 when target executable is missing"
        );
        assert!(
            shim.contains(&format!("exec {expected_escaped} \"$@\"")),
            "POSIX shim must single-quote escape executable for sync exec"
        );
        assert!(
            shim.contains(&format!(
                "nohup {expected_escaped} \"$@\" </dev/null >/dev/null 2>&1 &"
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
        let shim = render_windows_shim(
            tricky,
            r"C:\Users\Alice & Bob\AppData\Local",
            LauncherProfile::Release,
            true,
        )
        .expect("render Windows shim with special characters");

        assert!(
            shim.contains("setlocal DisableDelayedExpansion"),
            "Windows shim must disable delayed expansion so `!VAR!` never expands"
        );
        assert!(
            shim.contains(":check_args\r\nif \"%~1\"==\"\" goto :check_empty\r\n")
                && shim.contains(":check_empty\r\nif [%1]==[] goto :launch\r\n")
                && shim.contains("shift\r\ngoto :check_args\r\n"),
            "Windows shim must scan args with a shift loop and separate empty-arg check so quotes containing `&`, parentheses, and wildcards do not break cmd.exe"
        );
        assert!(
            !shim.contains("\"%1\""),
            "Windows shim must never wrap `%1` in quotes (would unquote `&` in quoted paths)"
        );
        assert!(
            !shim.contains("for %%A in (%*)"),
            "Windows shim must not use `for %%A in (%*)` which breaks on `)` and globs `*`/`?`"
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
    fn windows_shim_keeps_non_ascii_paths_out_of_the_commands() {
        let local = r"C:\Users\Zoë\AppData\Local";
        let shim = render_windows_shim(
            r"C:\Users\Zoë\AppData\Local\GitLane\GitLane.exe",
            local,
            LauncherProfile::Release,
            true,
        )
        .expect("render shim for a non-ASCII user name");
        assert!(
            shim.contains("start \"\" \"%LOCALAPPDATA%\\GitLane\\GitLane.exe\" %*"),
            "{shim}"
        );
        assert!(
            shim.lines()
                .all(|line| line.is_ascii() || line.starts_with("REM ")),
            "cmd.exe would misread non-ASCII text outside comments: {shim}"
        );

        let other_case = render_windows_shim(
            r"c:\users\Zoë\appdata\local\GitLane\GitLane.exe",
            local,
            LauncherProfile::Release,
            true,
        )
        .expect("render shim for a path reported in another case");
        assert!(
            other_case.contains("\"%LOCALAPPDATA%\\GitLane\\GitLane.exe\" %*"),
            "{other_case}"
        );
    }

    #[test]
    fn windows_shim_reads_other_non_ascii_paths_as_utf8() {
        let shim = render_windows_shim(
            r"D:\100% Zoë\GitLane.exe",
            r"C:\Users\alice\AppData\Local",
            LauncherProfile::Release,
            true,
        )
        .expect("render shim for a non-ASCII folder");
        assert!(
            shim.contains(
                "chcp 65001 >nul\r\nset \"GITLANE_EXE=D:\\100%% Zoë\\GitLane.exe\"\r\nchcp %GITLANE_CP% >nul\r\n:check_args\r\n"
            ),
            "the path must be read as UTF-8 and the code page restored: {shim}"
        );
        assert!(shim.contains("start \"\" \"%GITLANE_EXE%\" %*"), "{shim}");
        assert!(
            matches!(
                inspect_shim(&shim, LauncherProfile::Release.windows_marker()),
                ShimInspection::Owned {
                    path_managed: true,
                    ..
                }
            ),
            "the setup lines must not push the metadata out of the header"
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

    #[test]
    fn read_shim_header_caps_reads_and_rejects_binary_files() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock after epoch")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "gitlane-shim-header-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("create temp test dir");

        // Large valid UTF-8 file where the 4 KiB cap splits a multi-byte character.
        let utf8_path = dir.join("large-utf8.sh");
        let mut text = String::from("#!/bin/sh\n# gitlane-cli-launcher\n# target: \"/bin/a\"\n");
        let cap = usize::try_from(MAX_SHIM_HEADER_BYTES).expect("cap fits usize");
        while text.len() < cap - 1 {
            text.push('x');
        }
        text.push('é'); // 2-byte UTF-8 straddling the 4 KiB boundary
        text.push_str("tail-beyond-cap");
        fs::write(&utf8_path, &text).expect("write large utf8 file");

        let header = read_shim_header(&utf8_path).expect("bounded utf8 read should succeed");
        assert!(header.len() <= cap, "header read must stay within byte cap");
        assert_eq!(
            inspect_shim(&header, LauncherProfile::Release.posix_marker()),
            ShimInspection::Owned {
                target: Some("/bin/a".to_owned()),
                path_managed: false,
            }
        );

        // Large binary file should fail UTF-8 validation without reading beyond the cap.
        let bin_path = dir.join("binary");
        let mut binary = vec![0xFFu8; cap * 2];
        binary[0] = 0x7F;
        fs::write(&bin_path, &binary).expect("write binary file");
        assert!(
            read_shim_header(&bin_path).is_err(),
            "binary file must fail UTF-8 header read"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_shim_handles_quoted_ampersand_parens_and_sync_flags_in_cmd_exe() {
        use std::os::windows::process::CommandExt;
        use std::process::Command;

        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock after epoch")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "gitlane-win-cmd-shim-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("create temp test dir");

        let target = dir.join("fake-target.cmd");
        fs::write(&target, "@echo off\r\necho ARGS:%*\r\nexit /b 0\r\n")
            .expect("write fake target");
        let shim_path = dir.join("gitlane.cmd");
        let rendered = render_windows_shim(
            target.to_str().expect("utf8 target"),
            LauncherProfile::Release,
            false,
        )
        .expect("render Windows shim");
        fs::write(&shim_path, rendered).expect("write rendered shim");
        let shim_str = shim_path.to_str().expect("utf8 shim");

        // Quoted path containing `&` followed by `--version` (exercises the
        // `:check_args` scanner across the `&` arg before hitting `:sync`).
        let ampersand_out = Command::new("cmd.exe")
            .args(["/d", "/c"])
            .raw_arg(format!(
                r#"""{shim_str}" "C:\Projects\Alice & Bob" --version""#
            ))
            .output()
            .expect("run cmd.exe with quoted ampersand arg");
        assert!(
            ampersand_out.status.success(),
            "cmd.exe failed on quoted `&` path: {}",
            String::from_utf8_lossy(&ampersand_out.stderr)
        );
        let stdout = String::from_utf8_lossy(&ampersand_out.stdout);
        assert!(
            stdout.contains(r#"ARGS:"C:\Projects\Alice & Bob" --version"#),
            "expected literal quoted `&` arg forwarded intact, got: {stdout}"
        );

        // Empty quoted argument before `--version` must not terminate arg scanning early.
        let empty_arg_out = Command::new("cmd.exe")
            .args(["/d", "/c"])
            .raw_arg(format!(r#"""{shim_str}" "" --version""#))
            .output()
            .expect("run cmd.exe with empty quoted arg");
        assert!(
            empty_arg_out.status.success(),
            "cmd.exe failed on empty quoted arg: {}",
            String::from_utf8_lossy(&empty_arg_out.stderr)
        );
        assert!(
            String::from_utf8_lossy(&empty_arg_out.stdout).contains("--version"),
            "empty quoted arg before --version must still reach :sync"
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
