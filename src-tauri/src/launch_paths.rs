//! Desktop launch-path intake: CLI argument parsing, macOS `RunEvent::Opened`
//! `file://` URL extraction, and race-free cold-start vs warm-start delivery.
//!
//! Kept desktop-only so `src-tauri/src/git/` remains Tauri-free and the
//! headless `gitlane-agent` build is untouched.

use std::collections::HashSet;
use std::ffi::{OsStr, OsString};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use tauri::Manager;
#[cfg(any(target_os = "macos", test))]
use tauri::Url;

/// Brief usage text printed on `--help` / `-h` before Tauri starts.
pub(crate) const HELP_TEXT: &str = "\
Usage: gitlane [--] [PATH ...]

Open one or more local Git repositories in GitLane.
Reuses and focuses the running window when GitLane is already open.

Arguments:
  [PATH ...]     Repository root, subdirectory, file inside a repo, or linked
                 worktree. When multiple paths are given, all valid repos open
                 in order and the first becomes active. Use `--` before paths
                 starting with `-`.

Options:
  -h, --help     Print help
  -V, --version  Print version

macOS:
  open -a GitLane <path> [...]   Open via LaunchServices without the CLI launcher";

/// Outcome of parsing desktop CLI arguments before starting Tauri.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum CliAction {
    /// Start the GUI and queue these normalized repository paths for opening.
    Launch(Vec<String>),
    /// Print product name + package version to stdout and exit without GUI.
    PrintVersion,
    /// Print brief usage to stdout and exit without GUI.
    PrintHelp,
}

/// Parse positional path arguments and control flags from `args` (excluding
/// `argv[0]`), resolving relative paths against `cwd`.
pub(crate) fn parse_cli_args<I, S>(args: I, cwd: &Path) -> CliAction
where
    I: IntoIterator<Item = S>,
    S: Into<OsString>,
{
    let mut iter = args.into_iter().map(Into::into).peekable();
    let mut literal_paths = false;
    let mut paths = Vec::new();
    let mut seen = HashSet::new();

    while let Some(arg) = iter.next() {
        if !literal_paths && let Some(text) = arg.to_str() {
            match text {
                "--" => {
                    literal_paths = true;
                    continue;
                }
                "--version" | "-V" => return CliAction::PrintVersion,
                "--help" | "-h" => return CliAction::PrintHelp,
                _ if is_macos_defaults_flag(text) => {
                    // macOS Cocoa/LaunchServices defaults flags arrive as two
                    // tokens (`-NSDocumentRevisionsDebugMode YES`). Consume the
                    // following value unless it starts a new flag.
                    if iter
                        .peek()
                        .is_some_and(|next| next.to_str().is_none_or(|s| !s.starts_with('-')))
                    {
                        let _ = iter.next();
                    }
                    continue;
                }
                _ if text.starts_with('-') => continue,
                _ => {}
            }
        }

        if let Some(normalized) = normalize_path(&arg, cwd)
            && seen.insert(normalized.clone())
        {
            paths.push(normalized);
        }
    }

    CliAction::Launch(paths)
}

/// Extract normalized local paths from OS open URLs, strictly accepting only
/// `file://` URLs and ignoring every other scheme (`https://`, `gitlane://`, …).
#[cfg(any(target_os = "macos", test))]
pub(crate) fn parse_file_urls(urls: &[Url]) -> Vec<String> {
    let mut paths = Vec::new();
    let mut seen = HashSet::new();

    for url in urls {
        if url.scheme() != "file" {
            continue;
        }
        let Ok(path) = url.to_file_path() else {
            continue;
        };
        if let Some(normalized) = normalize_path_buf(&path)
            && seen.insert(normalized.clone())
        {
            paths.push(normalized);
        }
    }

    paths
}

/// Managed state bridging process startup / OS open events and the booting
/// webview so every launch path is delivered exactly once.
#[derive(Debug, Default)]
pub struct LaunchPathsState {
    inner: Mutex<LaunchPathsInner>,
}

#[derive(Debug, Default)]
struct LaunchPathsInner {
    pending: Vec<String>,
    frontend_ready: bool,
}

impl LaunchPathsState {
    /// Seed the queue with paths parsed from CLI arguments before Tauri boots.
    pub(crate) fn with_initial(paths: Vec<String>) -> Self {
        Self {
            inner: Mutex::new(LaunchPathsInner {
                pending: dedup_paths(paths),
                frontend_ready: false,
            }),
        }
    }

    /// Drain any buffered launch paths and latch `frontend_ready = true` so
    /// subsequent OS open requests emit directly to the live webview.
    pub(crate) fn take_pending(&self) -> Vec<String> {
        let mut inner = self.inner.lock().expect("launch paths mutex poisoned");
        inner.frontend_ready = true;
        std::mem::take(&mut inner.pending)
    }

    /// Return `true` once the frontend has drained startup paths.
    pub(crate) fn is_frontend_ready(&self) -> bool {
        self.inner
            .lock()
            .expect("launch paths mutex poisoned")
            .frontend_ready
    }

    /// Buffer `paths` while the webview is still booting (`None`), or return
    /// them for immediate event emission once the frontend has drained startup
    /// paths (`Some`).
    pub(crate) fn push_or_ready(&self, paths: Vec<String>) -> Option<Vec<String>> {
        let deduped = dedup_paths(paths);
        if deduped.is_empty() {
            return None;
        }
        let mut inner = self.inner.lock().expect("launch paths mutex poisoned");
        if inner.frontend_ready {
            Some(deduped)
        } else {
            for path in deduped {
                if !inner.pending.contains(&path) {
                    inner.pending.push(path);
                }
            }
            None
        }
    }
}

/// Queue or emit external open paths (from macOS `RunEvent::Opened` or
/// release-build single-instance CLI forwarding), bringing `"main"` to the
/// front on warm opens — including zero-argument activations.
pub(crate) fn deliver_open_paths(app: &tauri::AppHandle, paths: Vec<String>) {
    let state = app.state::<LaunchPathsState>();
    if paths.is_empty() {
        if state.is_frontend_ready() {
            focus_main_window(app);
        }
        return;
    }
    if let Some(ready_paths) = state.push_or_ready(paths) {
        focus_main_window(app);
        crate::events::emit(
            app,
            crate::events::OPEN_PATHS_REQUESTED,
            crate::events::OpenPathsRequestedEvent { paths: ready_paths },
        );
    }
}

fn focus_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Attach to the parent console on Windows release builds (`windows_subsystem =
/// "windows"`) before printing `--help` or `--version`, while preserving stdout
/// when already redirected to a file or pipe.
pub(crate) fn prepare_cli_stdout() {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
        use windows_sys::Win32::Storage::FileSystem::{
            FILE_TYPE_DISK, FILE_TYPE_PIPE, GetFileType,
        };
        use windows_sys::Win32::System::Console::{
            ATTACH_PARENT_PROCESS, AttachConsole, GetStdHandle, STD_OUTPUT_HANDLE,
        };

        // SAFETY: `GetStdHandle` and `GetFileType` are thread-safe Win32 queries
        // that take a constant handle selector and return a handle/enum value;
        // `AttachConsole(ATTACH_PARENT_PROCESS)` attaches the process to its
        // parent's console if one exists and fails benignly otherwise.
        unsafe {
            let stdout = GetStdHandle(STD_OUTPUT_HANDLE);
            let redirected = !stdout.is_null()
                && stdout != INVALID_HANDLE_VALUE
                && matches!(GetFileType(stdout), FILE_TYPE_DISK | FILE_TYPE_PIPE);
            if !redirected {
                let _ = AttachConsole(ATTACH_PARENT_PROCESS);
            }
        }
    }
}

/// Leave the caller's process group, so an agent tool or script that stops its
/// own group after `gitlane .` does not take the window down with it. Fails
/// harmlessly when GitLane already leads a group (Finder, or a foreground run).
/// Debug builds stay attached so Ctrl-C still stops `tauri dev`.
pub(crate) fn detach_from_caller() {
    #[cfg(unix)]
    if !cfg!(debug_assertions) {
        // SAFETY: `setsid` takes no pointers and only changes this process's
        // own session and process group.
        let _ = unsafe { libc::setsid() };
    }
}

/// The environment Tauri relaunches from after an update, without the launch
/// paths: replaying `.` would resolve against the new process's directory (`/`
/// on macOS) and replace the restored session. Managed on the builder, where it
/// takes precedence over the default Tauri adds in `build`.
pub(crate) fn restart_env() -> tauri::Env {
    let mut env = tauri::Env::default();
    env.args_os.truncate(1);
    env
}

/// Release-only single-instance plugin that forwards direct CLI invocations
/// (`gitlane .`, `gitlane` with no args) to the running window. Compiled in all
/// desktop builds so CI checks it, but registered in `lib.rs` only under
/// `#[cfg(not(debug_assertions))]` so `bun run tauri dev` stays isolated.
#[cfg_attr(
    debug_assertions,
    expect(
        dead_code,
        reason = "registered only in release builds so tauri dev stays isolated"
    )
)]
pub(crate) fn single_instance_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_single_instance::init(|app, args, cwd| {
        if let CliAction::Launch(paths) = parse_cli_args(args.into_iter().skip(1), Path::new(&cwd))
        {
            deliver_open_paths(app, paths);
        }
    })
}

fn is_macos_defaults_flag(arg: &str) -> bool {
    (arg.starts_with("-NS") || arg.starts_with("-Apple")) && !arg.contains('=')
}

fn normalize_path(raw: &OsStr, cwd: &Path) -> Option<String> {
    if raw.is_empty() {
        return None;
    }
    let path = Path::new(raw);
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    };
    normalize_path_buf(&joined)
}

fn normalize_path_buf(path: &Path) -> Option<String> {
    let mut normalized = lexically_normalize(path);
    // Pointing at a regular file inside a repository opens its enclosing
    // directory so libgit2 discovery targets the repo root.
    if normalized.is_file()
        && let Some(parent) = normalized.parent()
        && !parent.as_os_str().is_empty()
    {
        normalized = parent.to_path_buf();
    }
    normalized
        .to_str()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// Collapse `.` and `..` lexically without `fs::canonicalize`, preserving
/// nonexistent paths for user-visible recovery and avoiding Windows `\\?\`
/// verbatim prefixes.
fn lexically_normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Prefix(prefix) => out.push(prefix.as_os_str()),
            Component::RootDir => out.push(component.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                let can_pop = matches!(out.components().next_back(), Some(Component::Normal(_)));
                if can_pop {
                    out.pop();
                } else if !out.has_root() {
                    out.push(component.as_os_str());
                }
            }
            Component::Normal(part) => out.push(part),
        }
    }
    out
}

fn dedup_paths(paths: Vec<String>) -> Vec<String> {
    let mut out = Vec::with_capacity(paths.len());
    let mut seen = HashSet::with_capacity(paths.len());
    for path in paths {
        if !path.is_empty() && seen.insert(path.clone()) {
            out.push(path);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    use tauri::test::{mock_builder, mock_context, noop_assets};
    use tauri::{Manager, Url};

    use super::{CliAction, LaunchPathsState, parse_cli_args, parse_file_urls, restart_env};

    fn unique_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock after epoch")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "gitlane-launch-paths-{label}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    #[test]
    fn relaunch_uses_the_managed_env_without_launch_paths() {
        let mut env = restart_env();
        assert_eq!(env.args_os.len(), 1, "only argv[0] may survive a relaunch");

        // The marker proves Tauri relaunches from this env, not its own default.
        env.args_os.push("marker".into());
        let app = mock_builder()
            .manage(env.clone())
            .build(mock_context(noop_assets()))
            .expect("build mock app");
        assert_eq!(app.env().args_os, env.args_os);
    }

    #[test]
    fn resolves_relative_dot_and_parent_paths() {
        let base = unique_temp_dir("relative");
        let ui = base.join("packages").join("ui");
        let api = base.join("packages").join("api");

        let dot = parse_cli_args(["."], &base);
        assert_eq!(
            dot,
            CliAction::Launch(vec![base.to_string_lossy().into_owned()]),
            "`.` should resolve to cwd"
        );

        let parent = parse_cli_args(["../api"], &ui);
        assert_eq!(
            parent,
            CliAction::Launch(vec![api.to_string_lossy().into_owned()]),
            "`../api` should resolve lexically against cwd"
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn maps_existing_regular_file_to_parent_directory() {
        let dir = unique_temp_dir("file");
        let readme = dir.join("README.md");
        fs::write(&readme, "hello").expect("write test file");

        let action = parse_cli_args([readme.as_os_str()], &dir);
        assert_eq!(
            action,
            CliAction::Launch(vec![dir.to_string_lossy().into_owned()]),
            "existing regular file should normalize to its parent directory"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn preserves_nonexistent_paths_for_recovery() {
        let dir = unique_temp_dir("missing");
        let missing = dir.join("does-not-exist");

        let action = parse_cli_args([missing.as_os_str()], &dir);
        assert_eq!(
            action,
            CliAction::Launch(vec![missing.to_string_lossy().into_owned()]),
            "nonexistent path must be preserved rather than dropped"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn deduplicates_paths_in_first_seen_order() {
        let base = unique_temp_dir("dedup");
        let project = base.join("project");
        let other = base.join("other");

        let action = parse_cli_args(
            [
                ".".into(),
                other.as_os_str().to_os_string(),
                project.as_os_str().to_os_string(),
            ],
            &project,
        );
        assert_eq!(
            action,
            CliAction::Launch(vec![
                project.to_string_lossy().into_owned(),
                other.to_string_lossy().into_owned(),
            ]),
            "duplicate arguments must collapse while preserving first-seen order"
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn handles_version_and_help_flags_before_terminator() {
        let cwd = std::env::temp_dir();

        assert_eq!(
            parse_cli_args(["--version"], &cwd),
            CliAction::PrintVersion,
            "`--version` should request PrintVersion"
        );
        assert_eq!(
            parse_cli_args(["-V"], &cwd),
            CliAction::PrintVersion,
            "`-V` should request PrintVersion"
        );
        assert_eq!(
            parse_cli_args(["--help"], &cwd),
            CliAction::PrintHelp,
            "`--help` should request PrintHelp"
        );
        assert_eq!(
            parse_cli_args(["-h"], &cwd),
            CliAction::PrintHelp,
            "`-h` should request PrintHelp"
        );
    }

    #[test]
    fn treats_everything_after_double_dash_as_literal_path() {
        let cwd = unique_temp_dir("dash");
        let dash_repo = cwd.join("-dash-repo");
        let version_dir = cwd.join("--version");

        let action = parse_cli_args(["--", "-dash-repo", "--version"], &cwd);
        assert_eq!(
            action,
            CliAction::Launch(vec![
                dash_repo.to_string_lossy().into_owned(),
                version_dir.to_string_lossy().into_owned(),
            ]),
            "arguments after `--` must be treated as literal paths"
        );

        let _ = fs::remove_dir_all(&cwd);
    }

    #[test]
    fn ignores_macos_launchservices_and_unknown_flags() {
        let cwd = unique_temp_dir("flags");
        let repo = cwd.join("qa-repo");

        let macos_only = parse_cli_args(
            [
                "-psn_0_12345",
                "-NSDocumentRevisionsDebugMode",
                "YES",
                "-AppleLanguages",
                "(en)",
            ],
            &cwd,
        );
        assert_eq!(
            macos_only,
            CliAction::Launch(vec![]),
            "LaunchServices flags and their values must not become paths"
        );

        let with_repo = parse_cli_args(
            [
                "--remote-debugging-port=9222",
                "-NSDocumentRevisionsDebugMode",
                "-psn_0_99999",
                repo.to_str().expect("utf8 path"),
            ],
            &cwd,
        );
        assert_eq!(
            with_repo,
            CliAction::Launch(vec![repo.to_string_lossy().into_owned()]),
            "unknown toolkit flags must be ignored without swallowing repo paths"
        );

        let _ = fs::remove_dir_all(&cwd);
    }

    #[test]
    fn filters_file_urls_and_rejects_non_file_schemes() {
        let dir = unique_temp_dir("urls");
        let file = dir.join("README.md");
        fs::write(&file, "readme").expect("write url test file");

        let dir_url = Url::from_directory_path(&dir).expect("dir file url");
        let file_url = Url::from_file_path(&file).expect("file url");
        let https_url = Url::parse("https://example.com/repo").expect("https url");
        let deep_link = Url::parse("gitlane://open?path=/tmp/repo").expect("gitlane url");

        let parsed = parse_file_urls(&[https_url, deep_link, file_url, dir_url]);
        assert_eq!(
            parsed,
            vec![dir.to_string_lossy().into_owned()],
            "only file:// URLs should pass, normalizing regular files and deduplicating"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn state_buffers_on_cold_start_and_emits_immediately_when_warm() {
        let state = LaunchPathsState::with_initial(vec!["/tmp/a".into(), "/tmp/a".into()]);

        // Cold start: macOS `RunEvent::Opened` arriving before frontend drains
        // is buffered and deduplicated, not emitted.
        assert_eq!(
            state.push_or_ready(vec!["/tmp/a".into(), "/tmp/b".into()]),
            None,
            "cold-start push must buffer until frontend_ready latches"
        );

        // First drain returns all queued paths once and latches frontend_ready.
        assert_eq!(
            state.take_pending(),
            vec!["/tmp/a".to_string(), "/tmp/b".to_string()],
            "take_pending must return initial + cold-buffered paths in order"
        );

        // Second drain (StrictMode / reload) sees nothing.
        assert_eq!(
            state.take_pending(),
            Vec::<String>::new(),
            "second take_pending must not replay stale launch paths"
        );

        // Warm start: returns paths immediately for event emission without buffering.
        assert_eq!(
            state.push_or_ready(vec!["/tmp/c".into(), "/tmp/c".into()]),
            Some(vec!["/tmp/c".to_string()]),
            "warm push must return deduplicated paths for immediate emit"
        );
        assert_eq!(
            state.take_pending(),
            Vec::<String>::new(),
            "warm push must not leave duplicate paths in pending queue"
        );
    }
}
