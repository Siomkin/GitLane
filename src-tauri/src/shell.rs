//! Helpers for spawning external CLIs (`git`, `gh`, agent binaries).
//!
//! macOS launches GUI apps with a minimal PATH (`/usr/bin:/bin:/usr/sbin:/sbin`)
//! that excludes everything the user's shell profile adds — Homebrew's
//! `/opt/homebrew/bin`, but also `~/.local/bin`, `~/.bun/bin`, `~/.kimi-code/bin`,
//! etc. So binaries like `gh`, `claude`, `codex`, `opencode`, and `kimi` are
//! invisible to the app even though `which <name>` works in a login shell.
//!
//! [`path`] resolves the user's real login-shell PATH once (cached) and falls
//! back to a Homebrew-augmented guess if that fails. Callers do
//! `cmd.env("PATH", crate::shell::path())` before `.output()`/`.spawn()`.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;
#[cfg(not(windows))]
use std::time::Duration;

mod timed;
pub(crate) use timed::{ChildSlot, output_within, reap, watchdog};

/// How long the login shell gets to print PATH. A profile that hangs (a
/// prompt waiting on input, a network mount) would otherwise pin the first
/// spawn of every external CLI; past this the Homebrew fallback is used.
#[cfg(not(windows))]
const LOGIN_PATH_TIMEOUT: Duration = Duration::from_secs(5);

/// Directories Homebrew installs into. Apple Silicon uses `/opt/homebrew`,
/// Intel Macs `/usr/local`; both are checked so a single binary works everywhere.
/// Listed in priority order — first hit wins. Used only as a fallback when the
/// login-shell PATH can't be resolved.
const HOMEBREW_BINS: &[&str] = &["/opt/homebrew/bin", "/usr/local/bin"];

/// The PATH this app should use when spawning external binaries: the user's
/// login-shell PATH when resolvable (see [`login_path`]), else the current
/// process PATH augmented with Homebrew dirs (see [`augment`]). Result is cached
/// for the process lifetime — profiles don't change at runtime.
pub fn path() -> String {
    static CACHE: OnceLock<String> = OnceLock::new();
    CACHE.get_or_init(init).clone()
}

/// Compute the PATH to cache: login-shell PATH if resolvable, else augmented.
fn init() -> String {
    login_path().unwrap_or_else(|| augment(&std::env::var("PATH").unwrap_or_default()))
}

/// Resolve the user's full login-shell PATH by running `$SHELL -lic` to print
/// it. This sources both `.zprofile` and `.zshrc` (the `-l` + `-i` flags),
/// capturing every directory the user's profile adds — the same environment the
/// in-app terminal's own shell gets. Returns `None` if the shell can't run or
/// returns nothing usable.
fn login_path() -> Option<String> {
    #[cfg(windows)]
    {
        None
    }

    #[cfg(not(windows))]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
        login_path_of(&shell, LOGIN_PATH_TIMEOUT)
    }
}

/// [`login_path`] for one shell. PATH is printed between sentinels and only the
/// text between them is kept: an rc file that prints a banner or a prompt would
/// otherwise be glued onto the first PATH entry. `None` past `timeout`.
#[cfg(not(windows))]
fn login_path_of(shell: &str, timeout: Duration) -> Option<String> {
    login_path_with_env(shell, &[], timeout)
}

#[cfg(not(windows))]
fn login_path_with_env(shell: &str, envs: &[(&str, &Path)], timeout: Duration) -> Option<String> {
    const PATH_START: &str = "__GL_PATH_START__";
    const PATH_END: &str = "__GL_PATH_END__";
    let mut cmd = Command::new(shell);
    for (key, value) in envs {
        cmd.env(key, value);
    }
    cmd.args([
        "-lic",
        &format!("printf '{PATH_START}%s{PATH_END}' \"$PATH\""),
    ]);
    let stdout = output_within(cmd, timeout, 64 * 1024)?;
    let stdout = String::from_utf8_lossy(&stdout);
    let (_, rest) = stdout.split_once(PATH_START)?;
    let (path, _) = rest.split_once(PATH_END)?;
    let path = path.trim();
    (!path.is_empty()).then(|| path.to_string())
}

/// Keep a spawned console binary (`git`, `gh`, `gpg`, …) from flashing a
/// visible conhost window on Windows: this app is a GUI-subsystem binary, so
/// every console-subsystem child otherwise allocates its own console window —
/// one black flash per spawn, focus-stealing included (GL-81). No-op on other
/// platforms. Call on every `Command` for an external CLI before spawning.
pub fn hide_console(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

/// Whether `name` resolves to an executable in any [`path`] directory — a pure
/// filesystem `which` with no subprocess. On Windows the bare name is expanded
/// through `PATHEXT` (`git-lfs` → `git-lfs.exe`, …), matching how the shell
/// itself resolves commands; a name that already carries an extension is
/// checked as-is.
pub fn command_on_path(name: &str) -> bool {
    resolve_in_dirs(name, &path()).is_some()
}

/// True for a `NAME=value` shell environment-assignment token, where `NAME` is
/// a valid shell identifier (`[A-Za-z_][A-Za-z0-9_]*`). These precede the
/// executable on a command line (`FOO=bar claude`), so both the agent PATH
/// probe and the ACP launcher peel them off before the program. A leading
/// `=`, a non-identifier name (e.g. an absolute path `"/a=b/cli"`), or no `=`
/// at all are not assignments.
pub fn is_env_assignment(token: &str) -> bool {
    match token.split_once('=') {
        Some((name, _)) if !name.is_empty() => {
            let mut chars = name.chars();
            matches!(chars.next(), Some(c) if c.is_ascii_alphabetic() || c == '_')
                && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
        }
        _ => false,
    }
}

/// The file to hand `Command::new` for a command's program token, when spawning
/// the bare name would fail.
///
/// Windows-only, and the whole reason it exists: `Command` appends `.exe` and
/// nothing else, so npm's `npx.cmd` — the launcher every
/// `npx -y @agentclientprotocol/…` adapter starts with — is invisible to it on a
/// machine where `npx` runs in every shell. Resolving through `PATHEXT` hands
/// `Command` a path it can spawn (std runs `.cmd`/`.bat` through `cmd.exe`
/// itself). Returns `None` when nothing matches, so the caller falls back to the
/// bare name and surfaces the OS's own error. `dirs` is the PATH the child will
/// get, so resolution and the spawn agree.
pub fn resolve_program(name: &str, dirs: &str) -> Option<PathBuf> {
    #[cfg(not(windows))]
    {
        // Unix `execvp` already resolves a bare name, and rewriting argv[0] to
        // an absolute path is a change with no upside.
        let _ = (name, dirs);
        None
    }

    #[cfg(windows)]
    {
        let named_path = Path::new(name);
        if named_path.is_absolute() || name.contains('/') || name.contains('\\') {
            return executable_names(name)
                .into_iter()
                .map(PathBuf::from)
                .find(|candidate| executable_exists(candidate));
        }
        resolve_in_dirs(name, dirs)
    }
}

/// The PATH scan behind [`command_on_path`] and [`resolve_program`],
/// parameterized on the directory list so tests can probe a controlled dir
/// instead of the process PATH. First hit in PATH order wins, matching the
/// shell.
fn resolve_in_dirs(name: &str, dirs: &str) -> Option<PathBuf> {
    if name.is_empty() {
        return None;
    }
    let candidates = executable_names(name);
    std::env::split_paths(dirs).find_map(|dir| {
        candidates
            .iter()
            .map(|candidate| dir.join(candidate))
            .find(|candidate| executable_exists(candidate))
    })
}

/// Whether `path` is a file this process could execute. Unix checks the
/// executable bits; Windows has none, so a plain file check is the closest
/// gate (PATHEXT filtering happens in [`executable_names`]).
pub fn executable_exists(path: &Path) -> bool {
    path.is_file() && is_executable(path)
}

#[cfg(unix)]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .map(|meta| meta.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

#[cfg(not(unix))]
fn is_executable(path: &Path) -> bool {
    path.is_file()
}

/// The candidate filenames `name` may resolve to on this platform: the bare
/// name everywhere, plus `PATHEXT` expansions on Windows (unless the name
/// already has an extension).
fn executable_names(name: &str) -> Vec<String> {
    #[cfg(windows)]
    {
        let pathext =
            std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".to_string());
        expand_pathext(name, &pathext)
    }

    #[cfg(not(windows))]
    {
        vec![name.to_string()]
    }
}

/// Pure PATHEXT expansion, kept platform-free so unix CI covers the Windows
/// resolution rules (the GL-80 bug — `git-lfs` never matching `git-lfs.exe` —
/// lived exactly here). A name that already carries an extension is returned
/// as-is; a bare name gets each non-empty PATHEXT entry appended.
#[cfg_attr(
    all(not(windows), not(test)),
    expect(
        dead_code,
        reason = "PATHEXT lookup is Windows-only; unit tests cover it everywhere"
    )
)]
fn expand_pathext(name: &str, pathext: &str) -> Vec<String> {
    if Path::new(name).extension().is_some() {
        return vec![name.to_string()];
    }
    pathext
        .split(';')
        .filter(|ext| !ext.is_empty())
        .map(|ext| format!("{name}{ext}"))
        .collect()
}

/// Refuse a path the OS opener could read as a flag. Absolute paths cannot
/// start with `-`; a relative name like `-dash` would be parsed as options
/// by `open -R` / `xdg-open` / `explorer /select,`.
pub fn require_absolute(path: &Path) -> Result<&Path, String> {
    if path.is_absolute() {
        Ok(path)
    } else {
        Err(format!(
            "refusing to pass a non-absolute path to the OS opener: {}",
            path.display()
        ))
    }
}

/// Reveal `path` in the OS file manager (macOS Finder, Windows Explorer, or the
/// default Linux handler), selecting the item where the platform supports it.
/// The one OS reveal table: the onboarding "Reveal in Finder" action and the
/// Files panel's Reveal (after its worktree guard) both land here. On Linux,
/// `xdg-open` cannot select an item, so a non-directory reveals its parent
/// directory rather than opening the file itself.
/// Spawns and returns immediately — the file manager owns the window.
pub fn reveal(path: &Path) -> Result<(), String> {
    let path = require_absolute(path)?;
    let mut cmd = {
        #[cfg(target_os = "macos")]
        {
            let mut c = Command::new("open");
            c.arg("-R").arg(path);
            c
        }
        #[cfg(target_os = "windows")]
        {
            let mut c = Command::new("explorer");
            // `/select,<path>` highlights the item in its parent folder.
            c.arg(format!("/select,{}", path.display()));
            c
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            // `symlink_metadata` (no-follow): a symlink leaf is treated as a file
            // so its containing dir opens, never the followed target outside the
            // worktree.
            let is_directory = std::fs::symlink_metadata(path)
                .map(|meta| meta.is_dir())
                .unwrap_or(false);
            let dir = if is_directory {
                path
            } else {
                path.parent().unwrap_or(path)
            };
            xdg_open(dir)
        }
    };
    cmd.env("PATH", path_var());
    hide_console(&mut cmd);
    cmd.spawn()
        .map_err(|e| format!("failed to reveal {}: {e}", path.display()))?;
    Ok(())
}

/// `xdg-open <path>` with no `--`: xdg-utils' `xdg-open` rejects any `-`
/// argument (including `--`) as an unexpected option. Safe only because every
/// caller passes a [`require_absolute`] path, which cannot start with `-`.
#[cfg_attr(
    all(any(target_os = "macos", windows), not(test)),
    expect(dead_code, reason = "xdg-open is the Linux and BSD opener")
)]
pub fn xdg_open(path: &Path) -> Command {
    let mut cmd = Command::new("xdg-open");
    cmd.arg(path);
    cmd
}

/// Internal alias so [`reveal`] can reuse the augmented PATH without colliding
/// with its `path` parameter name.
fn path_var() -> String {
    path()
}

/// Pure fallback: `current` with existing Homebrew `bin` directories prepended
/// (when they exist on disk and aren't already listed). Dirs already present are
/// not duplicated.
fn augment(current: &str) -> String {
    let mut paths: Vec<PathBuf> = std::env::split_paths(current).collect();
    let mut seen: Vec<PathBuf> = paths.clone();

    let mut prefix: Vec<PathBuf> = Vec::new();
    for dir in HOMEBREW_BINS {
        let path = PathBuf::from(dir);
        if path.is_dir() && !seen.contains(&path) {
            prefix.push(path.clone());
            seen.push(path);
        }
    }

    if prefix.is_empty() {
        current.to_string()
    } else {
        prefix.append(&mut paths);
        std::env::join_paths(prefix)
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|_| current.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn xdg_open_argv_is_the_absolute_path_alone() {
        let path = Path::new("/home/u/repo/file.txt");
        let cmd = xdg_open(require_absolute(path).unwrap());
        assert_eq!(cmd.get_program(), "xdg-open");
        let args: Vec<_> = cmd.get_args().collect();
        assert_eq!(args, [path.as_os_str()]);
    }

    #[cfg(not(windows))]
    #[test]
    fn login_path_captures_real_shell_profile_and_rc_additions() {
        use std::sync::atomic::{AtomicU64, Ordering};

        static SEQ: AtomicU64 = AtomicU64::new(0);
        struct TempDirGuard(PathBuf);
        impl Drop for TempDirGuard {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }

        let dir = std::env::temp_dir().join(format!(
            "gitlane-login-path-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let _guard = TempDirGuard(dir.clone());

        let profile_dir = "/opt/gitlane-test-profile-bin";
        let rc_dir = "/opt/gitlane-test-rc-bin";

        let (shell, envs): (&str, Vec<(&str, &Path)>) = if Path::new("/bin/zsh").is_file() {
            std::fs::write(
                dir.join(".zprofile"),
                format!("export PATH=\"{profile_dir}:$PATH\"\n"),
            )
            .unwrap();
            std::fs::write(
                dir.join(".zshrc"),
                format!("export PATH=\"$PATH:{rc_dir}\"\n"),
            )
            .unwrap();
            (
                "/bin/zsh",
                vec![("ZDOTDIR", dir.as_path()), ("HOME", dir.as_path())],
            )
        } else if Path::new("/bin/bash").is_file() {
            std::fs::write(
                dir.join(".bash_profile"),
                format!(
                    "export PATH=\"{profile_dir}:$PATH\"\n[ -f \"$HOME/.bashrc\" ] && . \"$HOME/.bashrc\"\n"
                ),
            )
            .unwrap();
            std::fs::write(
                dir.join(".bashrc"),
                format!("export PATH=\"$PATH:{rc_dir}\"\n"),
            )
            .unwrap();
            ("/bin/bash", vec![("HOME", dir.as_path())])
        } else {
            panic!("expected /bin/zsh or /bin/bash on Unix host");
        };

        let resolved = login_path_with_env(shell, &envs, LOGIN_PATH_TIMEOUT)
            .unwrap_or_else(|| panic!("login_path_with_env should resolve under {shell}"));
        let entries: Vec<&str> = resolved.split(':').collect();
        assert!(
            entries.contains(&profile_dir),
            "login PATH from {shell} missing profile dir {profile_dir}: {resolved}"
        );
        assert!(
            entries.contains(&rc_dir),
            "login PATH from {shell} missing rc dir {rc_dir}: {resolved}"
        );
    }

    #[test]
    fn require_absolute_rejects_relative_and_leading_dash_names() {
        assert!(require_absolute(Path::new("-dash")).is_err());
        assert!(require_absolute(Path::new("relative/foo")).is_err());
        assert!(require_absolute(Path::new("")).is_err());
    }

    #[test]
    fn require_absolute_accepts_an_absolute_temp_path() {
        let abs = std::env::temp_dir();
        assert!(abs.is_absolute());
        assert_eq!(require_absolute(&abs).unwrap(), abs.as_path());
    }

    #[test]
    fn reveal_refuses_a_leading_dash_name_without_spawning() {
        let err =
            reveal(Path::new("-dash")).expect_err("relative dash name must not reach the opener");
        assert!(err.contains("-dash"), "{err}");
    }

    #[test]
    fn command_on_path_finds_real_binaries_and_rejects_absent_ones() {
        // `git` is a hard requirement of this app and of the test environment.
        assert!(command_on_path("git"), "git must resolve on PATH");
        assert!(!command_on_path("gitlane-definitely-absent-binary"));
        assert!(!command_on_path(""));
    }

    // The GL-80 regression: a bare `git-lfs` must expand to `git-lfs.exe` (& co)
    // on Windows. The expansion is pure so these run on every platform.
    #[test]
    fn expand_pathext_appends_each_extension_to_a_bare_name() {
        assert_eq!(
            expand_pathext("git-lfs", ".COM;.EXE;.BAT;.CMD"),
            vec!["git-lfs.COM", "git-lfs.EXE", "git-lfs.BAT", "git-lfs.CMD"]
        );
    }

    #[test]
    fn expand_pathext_keeps_a_name_with_extension_as_is() {
        // An explicit extension means the shell would not re-expand it — and the
        // bare name must NOT be a candidate for extensionless lookups (a plain
        // `git-lfs` file is not executable on Windows).
        assert_eq!(
            expand_pathext("git-lfs.exe", ".COM;.EXE"),
            vec!["git-lfs.exe"]
        );
        assert!(!expand_pathext("git-lfs", ".EXE").contains(&"git-lfs".to_string()));
    }

    #[test]
    fn expand_pathext_skips_empty_segments() {
        // A trailing `;` in PATHEXT (common after manual edits) must not create
        // a bare-name candidate.
        assert_eq!(expand_pathext("git-lfs", ";.EXE;"), vec!["git-lfs.EXE"]);
    }

    #[cfg(unix)]
    #[test]
    fn command_in_dirs_respects_the_executable_bit() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join("gitlane-command-in-dirs-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let exec = dir.join("git-lfs");
        std::fs::write(&exec, "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&exec, std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::write(dir.join("not-exec"), "").unwrap();

        let dirs = dir.to_str().unwrap();
        assert_eq!(resolve_in_dirs("git-lfs", dirs), Some(exec));
        assert!(
            resolve_in_dirs("not-exec", dirs).is_none(),
            "plain file must not match"
        );
        assert!(resolve_in_dirs("absent", dirs).is_none());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn command_in_dirs_resolves_exe_via_pathext_on_windows() {
        let dir = std::env::temp_dir().join("gitlane-command-in-dirs-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // A normal Windows install ships `git-lfs.exe`; the bare name must
        // resolve to it. A bare extensionless file must NOT match.
        std::fs::write(dir.join("git-lfs.exe"), "").unwrap();
        std::fs::write(dir.join("other-tool"), "").unwrap();

        let dirs = dir.to_str().unwrap();
        // The candidate carries PATHEXT's own casing (`.EXE`), which names the
        // same file on a case-insensitive filesystem.
        assert_eq!(
            resolved_file_name(resolve_in_dirs("git-lfs", dirs)).as_deref(),
            Some("git-lfs.exe")
        );
        assert!(resolve_in_dirs("other-tool", dirs).is_none());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn resolve_in_dirs_finds_the_cmd_shim_npm_installs() {
        // The npx regression: npm ships `npx` (a shell script Windows cannot
        // execute) beside `npx.cmd`, and `Command::new("npx")` only ever looks
        // for `npx.exe`. Resolution must name the `.cmd`, never the
        // extensionless sibling — spawning that one fails with "not a valid
        // Win32 application".
        let dir = std::env::temp_dir().join("gitlane-resolve-npx-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("npx"), "#!/bin/sh\n").unwrap();
        std::fs::write(dir.join("npx.cmd"), "@echo off\n").unwrap();

        let dirs = dir.to_str().unwrap();
        assert_eq!(
            resolved_file_name(resolve_in_dirs("npx", dirs)).as_deref(),
            Some("npx.cmd")
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The resolved file name, lowercased — PATHEXT is uppercase, the files on
    /// disk are not, and on Windows the two name the same file.
    #[cfg(windows)]
    fn resolved_file_name(resolved: Option<PathBuf>) -> Option<String> {
        Some(
            resolved?
                .file_name()?
                .to_string_lossy()
                .to_ascii_lowercase(),
        )
    }

    /// A shell whose rc prints a banner before running the command.
    #[cfg(not(windows))]
    #[test]
    fn login_path_ignores_what_the_rc_file_prints() {
        use std::os::unix::fs::PermissionsExt;

        let dir = std::env::temp_dir().join(format!("gitlane-banner-shell-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let shell = dir.join("bannersh");
        // Drops `-lic` and runs the command as `$SHELL -lic <command>` would.
        std::fs::write(
            &shell,
            "#!/bin/sh\necho 'Welcome back'\nPATH=/opt/fake/bin:/usr/bin\nshift\neval \"$1\"\necho bye\n",
        )
        .unwrap();
        std::fs::set_permissions(&shell, std::fs::Permissions::from_mode(0o755)).unwrap();
        // On Linux a sibling test's fork can briefly hold the write fd, and
        // exec then fails ETXTBSY; wait until the script execs.
        for _ in 0..100 {
            match Command::new(&shell).output() {
                Err(e) if e.raw_os_error() == Some(libc::ETXTBSY) => {
                    std::thread::sleep(Duration::from_millis(10));
                }
                _ => break,
            }
        }

        let path = login_path_of(shell.to_str().unwrap(), LOGIN_PATH_TIMEOUT);

        assert_eq!(path.as_deref(), Some("/opt/fake/bin:/usr/bin"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A shell whose rc hangs is abandoned at the timeout, not waited on.
    #[cfg(not(windows))]
    #[test]
    fn login_path_gives_up_on_a_shell_that_hangs() {
        use std::os::unix::fs::PermissionsExt;

        let dir =
            std::env::temp_dir().join(format!("gitlane-hanging-shell-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let shell = dir.join("hangsh");
        std::fs::write(&shell, "#!/bin/sh\nsleep 30\n").unwrap();
        std::fs::set_permissions(&shell, std::fs::Permissions::from_mode(0o755)).unwrap();

        let started = std::time::Instant::now();
        let path = login_path_of(shell.to_str().unwrap(), Duration::from_millis(300));

        assert_eq!(path, None);
        assert!(started.elapsed() < Duration::from_secs(5));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn augment_prepends_existing_homebrew_dir() {
        let existing = HOMEBREW_BINS.iter().find(|d| Path::new(d).is_dir());
        match existing {
            Some(dir) => {
                let current = std::env::join_paths(["/usr/bin", "/bin"]).unwrap();
                let out = augment(&current.to_string_lossy());
                let paths: Vec<PathBuf> = std::env::split_paths(&out).collect();
                assert_eq!(
                    paths.first(),
                    Some(&PathBuf::from(dir)),
                    "{dir} should be prepended: {out}"
                );
            }
            None => {
                let current = std::env::join_paths(["/usr/bin", "/bin"]).unwrap();
                assert_eq!(
                    augment(&current.to_string_lossy()),
                    current.to_string_lossy()
                );
            }
        }
    }

    #[test]
    fn augment_does_not_duplicate_an_already_present_dir() {
        let dir = "/opt/homebrew/bin";
        let current = std::env::join_paths([dir, "/usr/bin", "/bin"]).unwrap();
        let out = augment(&current.to_string_lossy());
        let count = std::env::split_paths(&out)
            .filter(|s| s == Path::new(dir))
            .count();
        assert_eq!(count, 1, "dir should appear exactly once: {out}");
    }

    #[test]
    fn augment_unchanged_when_no_homebrew_dirs_exist() {
        if HOMEBREW_BINS.iter().any(|d| Path::new(d).is_dir()) {
            return;
        }
        let current = std::env::join_paths(["/usr/bin", "/bin"]).unwrap();
        assert_eq!(
            augment(&current.to_string_lossy()),
            current.to_string_lossy()
        );
    }
}
