//! Open a worktree path with the OS default app or `git difftool`.
//!
//! Paths use the same no-follow worktree guards as Reveal: a symlink in any
//! ancestor must not redirect outside the repository. Opening goes one step
//! further than Reveal and refuses a symlink *leaf* too — the OS opener follows
//! it, so unlike a git-mediated read it would reach the link's target.

use std::path::Path;
#[cfg(target_os = "macos")]
use std::process::Command;

use crate::shell::require_absolute;

use super::cli::{run_git, run_git_literal_paths};
#[cfg(feature = "desktop")]
use super::path_guards::resolve_existing_leaf_and_workdir;
use super::path_guards::{PathVerb, has_head, normalize_relative, resolve_existing_leaf};

/// Open `file` (repo-relative) with the OS default application. The leaf must
/// exist inside the worktree; missing/deleted paths and symlink escapes fail.
pub fn open_path_default(repo: &str, file: &str) -> Result<String, String> {
    let absolute = resolve_existing_leaf(repo, file, PathVerb::Open)?;
    open_default(&absolute)?;
    Ok(format!("Opened {}", absolute.display()))
}

/// Open `file` (repo-relative) in a configured external editor using
/// `command_template`. Enforces worktree containment and no-follow symlink
/// checks before spawning directly without a shell.
#[cfg(feature = "desktop")]
pub fn open_path_in_editor(
    repo: &str,
    file: &str,
    command_template: &str,
    fallback_paths: &[&str],
    line: Option<u32>,
) -> Result<String, String> {
    let (absolute, workdir) = resolve_existing_leaf_and_workdir(repo, file, PathVerb::Open)?;
    crate::external_editors::launch::launch_editor(
        &workdir,
        &absolute,
        command_template,
        fallback_paths,
        line,
    )?;
    Ok(format!("Opened {}", absolute.display()))
}

/// Open `file` in the configured `git difftool` against HEAD
/// (`git difftool --no-prompt HEAD -- <path>`). Requires `diff.tool` (or
/// `diff.guitool`). The path must exist in HEAD or the index so staged
/// additions and deletions both have a side to compare.
pub fn open_path_difftool(repo: &str, file: &str) -> Result<String, String> {
    let relative = normalize_relative(file, PathVerb::Open)?;
    ensure_diffable_against_head(repo, &relative)?;
    let tool = configured_diff_tool(repo)?;
    // Explicit HEAD base so a fully-staged modification (index == worktree)
    // still opens a meaningful diff, unlike the default index↔worktree mode.
    run_git_literal_paths(repo, &["difftool", "--no-prompt", "HEAD", "--", &relative])?;
    Ok(format!("Opened {relative} in {tool}"))
}

fn configured_diff_tool(repo: &str) -> Result<String, String> {
    for key in ["diff.tool", "diff.guitool"] {
        if let Ok(value) = run_git(repo, &["config", "--get", key]) {
            let tool = value.trim();
            if !tool.is_empty() {
                return Ok(tool.to_string());
            }
        }
    }
    Err(
        "No diff tool configured. Set `git config diff.tool <name>` (for example `opendiff` or `vscode`)."
            .to_string(),
    )
}

pub(super) fn ensure_diffable_against_head(repo: &str, file: &str) -> Result<(), String> {
    if !has_head(repo) {
        return Err(
            "Diff tool needs a commit to compare against; this repository has no HEAD yet."
                .to_string(),
        );
    }
    // Staged deletions leave the index; HEAD still has the blob. Staged new
    // files are the inverse — index has them, HEAD does not.
    if path_in_head(repo, file) || path_in_index(repo, file) {
        return Ok(());
    }
    Err(format!("{file} is not in HEAD or the index"))
}

fn path_in_head(repo: &str, file: &str) -> bool {
    // `HEAD:path` must be passed as one rev; literal-pathspecs is irrelevant
    // here and `cat-file -e` is the cheap existence probe.
    run_git(
        repo,
        &[
            "--literal-pathspecs",
            "cat-file",
            "-e",
            &format!("HEAD:{file}"),
        ],
    )
    .is_ok()
}

fn path_in_index(repo: &str, file: &str) -> bool {
    run_git_literal_paths(repo, &["ls-files", "--error-unmatch", "--", file]).is_ok()
}

fn open_default(path: &Path) -> Result<(), String> {
    let path = require_absolute(path)?;
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open")
            .arg(path)
            .status()
            .map_err(|e| format!("Couldn't open file: {e}"))?;
        if status.success() {
            Ok(())
        } else {
            Err(format!("open exited with {status}"))
        }
    }

    #[cfg(target_os = "windows")]
    {
        // ShellExecuteW opens via the file association without routing through
        // `cmd.exe`, so repository-controlled filenames containing `&` / `|`
        // cannot inject extra commands (GL-337 review).
        open_default_windows(path)
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let status = crate::shell::xdg_open(path)
            .status()
            .map_err(|e| format!("Couldn't open file: {e}"))?;
        if status.success() {
            Ok(())
        } else {
            Err(format!("xdg-open exited with {status}"))
        }
    }
}

#[cfg(target_os = "windows")]
fn open_default_windows(path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let operation: Vec<u16> = "open\0".encode_utf16().collect();
    // ShellExecuteW returns a value > 32 on success (HINSTANCE cast to pointer).
    // SAFETY: `operation` and `wide` are NUL-terminated UTF-16 buffers that
    // outlive the call; null is documented as valid for hwnd, parameters and
    // directory.
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            operation.as_ptr(),
            wide.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if result.addr() > 32 {
        Ok(())
    } else {
        Err(format!(
            "Couldn't open file (ShellExecuteW returned {})",
            result.addr()
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT_REPO_ID: AtomicU64 = AtomicU64::new(0);

    struct TestRepo(PathBuf);

    impl TestRepo {
        fn new(tag: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "gitlane-open-path-{tag}-{}-{}",
                std::process::id(),
                NEXT_REPO_ID.fetch_add(1, Ordering::Relaxed)
            ));
            git2::Repository::init(&path).expect("test repository should initialize");
            Self(path)
        }

        fn path(&self) -> &str {
            self.0.to_str().expect("utf-8 path")
        }
    }

    impl Drop for TestRepo {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn resolves_an_existing_leaf() {
        let repo = TestRepo::new("ok");
        fs::write(repo.0.join("a.txt"), "x\n").unwrap();
        let absolute = resolve_existing_leaf(repo.path(), "a.txt", PathVerb::Open).unwrap();
        assert_eq!(
            absolute.canonicalize().unwrap(),
            repo.0.join("a.txt").canonicalize().unwrap()
        );
    }

    #[test]
    fn rejects_missing_and_unsafe_paths() {
        let repo = TestRepo::new("bad");
        assert!(resolve_existing_leaf(repo.path(), "gone.txt", PathVerb::Open).is_err());
        assert!(normalize_relative("../outside", PathVerb::Open).is_err());
        assert!(normalize_relative(".git/config", PathVerb::Open).is_err());
        assert!(normalize_relative("/abs", PathVerb::Open).is_err());
        assert!(open_default(Path::new("-dash")).is_err());
        assert!(open_default(Path::new("relative/foo")).is_err());
    }

    #[test]
    fn resolves_filenames_with_shell_metacharacters() {
        // Regression for the Windows cmd-injection class: the path must be
        // accepted as a literal worktree leaf, never parsed by a shell.
        let repo = TestRepo::new("meta");
        let name = "a&b|c.txt";
        fs::write(repo.0.join(name), "x\n").unwrap();
        let absolute = resolve_existing_leaf(repo.path(), name, PathVerb::Open).unwrap();
        assert_eq!(
            absolute.canonicalize().unwrap(),
            repo.0.join(name).canonicalize().unwrap()
        );
    }

    #[cfg(feature = "desktop")]
    #[test]
    fn open_path_in_editor_rejects_escapes_dot_git_and_missing_files() {
        let repo = TestRepo::new("editor-bad");
        assert!(
            open_path_in_editor(repo.path(), "../outside.txt", "true {file}", &[], None).is_err()
        );
        assert!(open_path_in_editor(repo.path(), ".git/config", "true {file}", &[], None).is_err());
        assert!(open_path_in_editor(repo.path(), ".GIT/config", "true {file}", &[], None).is_err());
        assert!(open_path_in_editor(repo.path(), "missing.txt", "true {file}", &[], None).is_err());
    }

    #[cfg(all(unix, feature = "desktop"))]
    #[test]
    fn open_path_in_editor_rejects_symlink_escapes_and_passes_literal_filenames() {
        use std::os::unix::fs::{PermissionsExt, symlink};

        let repo = TestRepo::new("editor-ok");
        let outside = TestRepo::new("editor-outside");
        let outside_file = outside.0.join("secret.txt");
        fs::write(&outside_file, "secret").unwrap();
        symlink(&outside_file, repo.0.join("escape-leaf.txt")).unwrap();
        symlink(&outside.0, repo.0.join("escape-dir")).unwrap();

        assert!(
            open_path_in_editor(repo.path(), "escape-leaf.txt", "true {file}", &[], None).is_err(),
            "symlink leaf pointing outside worktree must be refused"
        );
        assert!(
            open_path_in_editor(
                repo.path(),
                "escape-dir/secret.txt",
                "true {file}",
                &[],
                None
            )
            .is_err(),
            "ancestor symlink pointing outside worktree must be refused"
        );

        let out_file = outside.0.join("args.txt");
        let script = outside.0.join("mock-editor.sh");
        fs::write(
            &script,
            format!(
                "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"{}\"\n",
                out_file.display()
            ),
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        let template = format!("\"{}\" {{repo}} {{file}}:{{line}}", script.display());

        for name in ["a&b|c$(id).txt", "with spaces.txt", "-leading-dash.txt"] {
            let _ = fs::remove_file(&out_file);
            fs::write(repo.0.join(name), "ok\n").unwrap();

            let mut launched = None;
            for _ in 0..20 {
                match open_path_in_editor(repo.path(), name, &template, &[], Some(12)) {
                    Ok(msg) => {
                        launched = Some(msg);
                        break;
                    }
                    Err(err) if err.contains("Text file busy") => {
                        std::thread::sleep(std::time::Duration::from_millis(10));
                    }
                    Err(err) => panic!("unexpected error for {name}: {err}"),
                }
            }
            assert!(launched.is_some(), "expected launch success for {name}");

            let mut captured = String::new();
            for _ in 0..100 {
                if let Ok(text) = fs::read_to_string(&out_file)
                    && !text.is_empty()
                {
                    captured = text;
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            let expected_repo = repo.0.canonicalize().unwrap();
            let expected_file = expected_repo.join(name);
            let lines: Vec<&str> = captured.lines().collect();
            assert_eq!(lines.len(), 2, "unexpected args for {name}: {captured:?}");
            assert_eq!(Path::new(lines[0]).canonicalize().unwrap(), expected_repo);
            assert_eq!(
                lines[1]
                    .strip_suffix(":12")
                    .map(|p| Path::new(p).canonicalize().unwrap()),
                Some(expected_file)
            );
        }
    }
}
