//! Executable availability probing for external editor command templates.

use super::defaults::fallback_paths_for_program;
use super::{EditorProbeResult, ExternalEditor};
use crate::shell;
use std::path::{Path, PathBuf};

/// Probe whether `editor`'s command resolves on PATH or via macOS `.app` bundle
/// fallbacks.
#[cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "exposed helper for callers probing an ExternalEditor"
    )
)]
pub fn probe_editor(editor: &ExternalEditor) -> EditorProbeResult {
    probe_command(&editor.command)
}

/// Probe whether `command`'s executable token resolves on the login-shell PATH
/// or via built-in macOS `.app` bundle CLI fallbacks. Never launches a process
/// and never panics on unbalanced quotes or empty strings.
pub fn probe_command(command: &str) -> EditorProbeResult {
    let Some(program) = executable_token(command) else {
        return EditorProbeResult::unavailable();
    };
    let path_dirs = shell::path();
    let fallbacks = fallback_paths_for_program(&program);
    let home = std::env::home_dir();
    probe_program_in(&program, &path_dirs, fallbacks, home.as_deref())
}

/// Given a full command template, return the built-in macOS fallback paths
/// matching its executable token (or `&[]` when not a built-in bare binary).
pub fn fallback_paths_for_command(command: &str) -> &'static [&'static str] {
    match executable_token(command) {
        Some(program) if !is_explicit_path(&program) => fallback_paths_for_program(&program),
        _ => &[],
    }
}

/// Extract the executable token from `command`: tokenize honoring shell quotes,
/// then skip any leading `VAR=value` environment assignments. Returns `None`
/// for empty commands, assignment-only commands, or unbalanced quotes.
pub(super) fn executable_token(command: &str) -> Option<String> {
    let tokens = shell_words::split(command).ok()?;
    tokens.into_iter().find(|t| !shell::is_env_assignment(t))
}

/// Pure probe parameterized by `path_dirs`, `fallbacks`, and `home` so unit
/// tests can verify PATH hits, explicit paths, Windows PATHEXT, and macOS
/// bundle fallbacks deterministically on any host.
#[cfg(test)]
pub(super) fn probe_command_in(
    command: &str,
    path_dirs: &str,
    fallbacks: &[&str],
    home: Option<&Path>,
) -> EditorProbeResult {
    let Some(program) = executable_token(command) else {
        return EditorProbeResult::unavailable();
    };
    probe_program_in(&program, path_dirs, fallbacks, home)
}

pub(super) fn probe_program_in(
    program: &str,
    path_dirs: &str,
    fallbacks: &[&str],
    home: Option<&Path>,
) -> EditorProbeResult {
    match resolve_executable(program, path_dirs, fallbacks, home) {
        Some(path) => EditorProbeResult {
            available: true,
            resolved_path: Some(path.to_string_lossy().into_owned()),
        },
        None => EditorProbeResult::unavailable(),
    }
}

/// True when `path` is a Windows batch script (`.cmd` or `.bat`, case-insensitive).
/// Rust's `std::process::Command` routes batch files through `cmd.exe`, which
/// would expose repository-controlled filenames to shell metacharacter parsing.
pub(super) fn is_shell_script_target(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("cmd") || ext.eq_ignore_ascii_case("bat"))
}

/// True when `program` is a bare name that resolves on `path_dirs` to a batch
/// script (`.cmd` / `.bat`), so `launch` can refuse it before `Command::new`
/// lets Windows' own `CreateProcess` search find and execute it via `cmd.exe`.
pub(super) fn is_batch_command_on_path(program: &str, path_dirs: &str) -> bool {
    if program.is_empty() || is_explicit_path(program) {
        return false;
    }
    shell::resolve_in_dirs(program, path_dirs).is_some_and(|p| is_shell_script_target(&p))
}

/// Resolve `program` to an existing non-batch executable path: explicit paths
/// check the filesystem directly (plus Windows `PATHEXT` excluding `.cmd`/`.bat`);
/// bare names scan `path_dirs` (rejecting `.cmd`/`.bat`) and then `fallbacks`.
pub(super) fn resolve_executable(
    program: &str,
    path_dirs: &str,
    fallbacks: &[&str],
    home: Option<&Path>,
) -> Option<PathBuf> {
    if program.is_empty() {
        return None;
    }
    let path = Path::new(program);
    if is_explicit_path(program) {
        if is_shell_script_target(path) {
            return None;
        }
        if shell::executable_exists(path) {
            return Some(path.to_path_buf());
        }
        return shell::resolve_program(program, path_dirs).filter(|p| !is_shell_script_target(p));
    }

    if let Some(found) = shell::resolve_in_dirs(program, path_dirs)
        && !is_shell_script_target(&found)
    {
        return Some(found);
    }

    for candidate in fallbacks {
        let expanded = expand_fallback_path(candidate, home);
        if !is_shell_script_target(&expanded) && shell::executable_exists(&expanded) {
            return Some(expanded);
        }
    }
    None
}

fn is_explicit_path(program: &str) -> bool {
    Path::new(program).is_absolute() || program.contains('/') || program.contains('\\')
}

pub(super) fn expand_fallback_path(path: &str, home: Option<&Path>) -> PathBuf {
    if let Some(rest) = path.strip_prefix("~/")
        && let Some(home_dir) = home
    {
        return home_dir.join(rest);
    }
    #[cfg(target_os = "windows")]
    {
        for var in ["LOCALAPPDATA", "ProgramFiles"] {
            let prefix = format!("%{var}%");
            if let Some(rest) = path.strip_prefix(&prefix)
                && let Some(base) = std::env::var_os(var)
            {
                let trimmed = rest.trim_start_matches(['\\', '/']);
                return PathBuf::from(base).join(trimmed);
            }
        }
    }
    PathBuf::from(path)
}
