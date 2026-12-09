//! Executable availability probing for external editor command templates.

use super::defaults::fallback_paths_for_program;
#[cfg(not(windows))]
use super::defaults::is_builtin_macos_app_bundle;
use super::{EditorProbeResult, ExternalEditor};
use crate::shell;
#[cfg(not(windows))]
use std::path::Component;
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
    match resolve_executable_outcome(program, path_dirs, fallbacks, home) {
        ResolveOutcome::Executable(path) => EditorProbeResult {
            available: true,
            resolved_path: Some(path.to_string_lossy().into_owned()),
        },
        ResolveOutcome::BatchScript | ResolveOutcome::NotFound => EditorProbeResult::unavailable(),
    }
}

/// Outcome of resolving an external editor executable token.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum ResolveOutcome {
    /// Resolved to a verified executable path (canonicalized and normalized
    /// to a native executable on Windows).
    Executable(PathBuf),
    /// No valid native executable was found, and at least one matching
    /// candidate was a Windows batch script (`.cmd`/`.bat`) that would route
    /// arguments through `cmd.exe`.
    BatchScript,
    /// No matching executable or batch script was found.
    NotFound,
}

/// Extract the file extension from `path`'s final segment after Win32-style
/// normalization (stripping trailing slashes, NTFS alternate data streams,
/// and trailing ASCII dots/spaces). Kept platform-free so Unix tests exercise
/// the same boundary rules as Windows.
fn normalized_windows_extension(path: &Path) -> Option<&str> {
    let raw = path.to_str()?;
    let trimmed_seps = raw.trim_end_matches(['/', '\\']);
    let file_name = trimmed_seps
        .rsplit(['/', '\\'])
        .next()
        .filter(|s| !s.is_empty())?;
    let base_name = file_name.split(':').next()?;
    let normalized = base_name.trim_end_matches(['.', ' ']);
    let (_, ext) = normalized.rsplit_once('.')?;
    (!ext.is_empty()).then_some(ext)
}

/// True when `path` is a Windows batch script (`.cmd` or `.bat`, case-insensitive)
/// after Win32 trailing dot/space and alternate-data-stream normalization.
/// Rust's `std::process::Command` routes batch files through `cmd.exe`, which
/// would expose repository-controlled filenames to shell metacharacter parsing.
pub(super) fn is_shell_script_target(path: &Path) -> bool {
    normalized_windows_extension(path)
        .is_some_and(|ext| ext.eq_ignore_ascii_case("cmd") || ext.eq_ignore_ascii_case("bat"))
}

/// True when `path` has a native Windows executable extension (`.exe` or
/// `.com`, case-insensitive) after Win32 normalization — the targets
/// `CreateProcessW` spawns directly without `cmd.exe` or a script host.
#[cfg_attr(
    all(not(windows), not(test)),
    expect(
        dead_code,
        reason = "Windows native-executable validation; unit tests cover it everywhere"
    )
)]
pub(super) fn is_windows_native_executable(path: &Path) -> bool {
    normalized_windows_extension(path)
        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe") || ext.eq_ignore_ascii_case("com"))
}

#[cfg_attr(
    all(not(windows), not(test)),
    expect(
        dead_code,
        reason = "Windows candidate validation; unit tests cover it everywhere"
    )
)]
enum CandidateCheck {
    Valid(PathBuf),
    BatchScript,
    Skip,
}

#[cfg_attr(
    all(not(windows), not(test)),
    expect(
        dead_code,
        reason = "Windows candidate validation; unit tests cover it everywhere"
    )
)]
fn validate_windows_candidate<F>(candidate: &Path, canonicalize: &F) -> CandidateCheck
where
    F: Fn(&Path) -> Option<PathBuf>,
{
    if !candidate.is_file() {
        return CandidateCheck::Skip;
    }
    let Some(canonical) = canonicalize(candidate) else {
        return CandidateCheck::Skip;
    };
    if is_shell_script_target(&canonical) {
        return CandidateCheck::BatchScript;
    }
    if is_windows_native_executable(&canonical) {
        return CandidateCheck::Valid(canonical);
    }
    CandidateCheck::Skip
}

#[cfg_attr(
    all(not(windows), not(test)),
    expect(
        dead_code,
        reason = "Windows PATHEXT candidate expansion; unit tests cover it everywhere"
    )
)]
fn windows_candidate_names(program: &str, pathext: &str) -> Vec<String> {
    let final_segment = program
        .trim_end_matches(['/', '\\'])
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(program);
    if final_segment.contains('.') {
        return vec![program.to_string()];
    }
    pathext
        .split(';')
        .filter(|ext| !ext.is_empty())
        .map(|ext| format!("{program}{ext}"))
        .collect()
}

/// Windows executable resolver, parameterized on `path_dirs`, `pathext`, and
/// `canonicalize` so Unix tests verify PATH filtering, canonicalization, and
/// batch-script rejection deterministically.
#[cfg_attr(
    all(not(windows), not(test)),
    expect(dead_code, reason = "Windows resolver; unit tests cover it everywhere")
)]
pub(super) fn resolve_windows_outcome<F>(
    program: &str,
    path_dirs: &[PathBuf],
    fallbacks: &[&str],
    home: Option<&Path>,
    pathext: &str,
    canonicalize: F,
) -> ResolveOutcome
where
    F: Fn(&Path) -> Option<PathBuf>,
{
    if program.is_empty() {
        return ResolveOutcome::NotFound;
    }
    if is_shell_script_target(Path::new(program)) {
        return ResolveOutcome::BatchScript;
    }

    let mut saw_batch = false;
    let candidates = windows_candidate_names(program, pathext);

    if is_explicit_path(program) {
        for candidate in candidates {
            match validate_windows_candidate(Path::new(&candidate), &canonicalize) {
                CandidateCheck::Valid(path) => return ResolveOutcome::Executable(path),
                CandidateCheck::BatchScript => saw_batch = true,
                CandidateCheck::Skip => {}
            }
        }
        return if saw_batch {
            ResolveOutcome::BatchScript
        } else {
            ResolveOutcome::NotFound
        };
    }

    for dir in path_dirs {
        for name in &candidates {
            let candidate = dir.join(name);
            match validate_windows_candidate(&candidate, &canonicalize) {
                CandidateCheck::Valid(path) => return ResolveOutcome::Executable(path),
                CandidateCheck::BatchScript => saw_batch = true,
                CandidateCheck::Skip => {}
            }
        }
    }

    for fallback in fallbacks {
        let expanded = expand_fallback_path(fallback, home);
        match validate_windows_candidate(&expanded, &canonicalize) {
            CandidateCheck::Valid(path) => return ResolveOutcome::Executable(path),
            CandidateCheck::BatchScript => saw_batch = true,
            CandidateCheck::Skip => {}
        }
    }

    if saw_batch {
        ResolveOutcome::BatchScript
    } else {
        ResolveOutcome::NotFound
    }
}

/// Extract the outermost macOS `.app` bundle name (e.g. `"Cursor.app"`) from
/// `path`, matching `.app` case-insensitively on normal path components.
#[cfg(not(windows))]
pub(super) fn macos_app_bundle_name(path: &Path) -> Option<&str> {
    path.components().find_map(|component| {
        let Component::Normal(name) = component else {
            return None;
        };
        let name = name.to_str()?;
        let is_app = Path::new(name)
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("app"));
        is_app.then_some(name)
    })
}

/// True when `candidate` on PATH canonicalizes into a built-in macOS `.app`
/// bundle that belongs to a different preset than `fallbacks` (e.g.
/// `/usr/local/bin/code -> /Applications/Cursor.app/.../code` while resolving
/// VS Code). Skipping these prevents one editor's PATH shim from hijacking
/// another preset.
#[cfg(not(windows))]
fn is_conflicting_builtin_app_bundle(candidate: &Path, fallbacks: &[&str]) -> bool {
    let has_fallback_bundle = fallbacks
        .iter()
        .any(|fallback| macos_app_bundle_name(Path::new(fallback)).is_some());
    if !has_fallback_bundle {
        return false;
    }
    let Ok(canonical) = std::fs::canonicalize(candidate) else {
        return false;
    };
    let Some(bundle_name) = macos_app_bundle_name(&canonical) else {
        return false;
    };
    let matches_current_fallbacks = fallbacks.iter().any(|fallback| {
        macos_app_bundle_name(Path::new(fallback))
            .is_some_and(|expected| expected.eq_ignore_ascii_case(bundle_name))
    });
    !matches_current_fallbacks && is_builtin_macos_app_bundle(bundle_name)
}

#[cfg(not(windows))]
fn resolve_unix_outcome(
    program: &str,
    path_dirs: &str,
    fallbacks: &[&str],
    home: Option<&Path>,
) -> ResolveOutcome {
    if program.is_empty() {
        return ResolveOutcome::NotFound;
    }
    let path = Path::new(program);
    if is_shell_script_target(path) {
        return ResolveOutcome::BatchScript;
    }
    if is_explicit_path(program) {
        if shell::executable_exists(path) {
            return ResolveOutcome::Executable(path.to_path_buf());
        }
        return ResolveOutcome::NotFound;
    }

    // Prefer canonical `.app` bundle CLI paths over PATH shims (e.g. Cursor
    // Agent CLI's `~/.local/bin/cursor` shim) when a built-in bundle is
    // installed; fall back to PATH for custom/Insiders/Homebrew installs.
    for candidate in fallbacks {
        let expanded = expand_fallback_path(candidate, home);
        if !is_shell_script_target(&expanded) && shell::executable_exists(&expanded) {
            return ResolveOutcome::Executable(expanded);
        }
    }

    for dir in std::env::split_paths(path_dirs) {
        let candidate = dir.join(program);
        if !is_shell_script_target(&candidate)
            && shell::executable_exists(&candidate)
            && !is_conflicting_builtin_app_bundle(&candidate, fallbacks)
        {
            return ResolveOutcome::Executable(candidate);
        }
    }
    ResolveOutcome::NotFound
}

/// Resolve `program` to a verified non-batch executable path. On Windows,
/// candidates are canonicalized and filtered during the search so a `.cmd`/`.bat`
/// wrapper earlier on PATH never hides a native `.exe`/`.com` later on PATH or
/// in fallbacks, and batch targets are rejected after Win32 path normalization.
pub(super) fn resolve_executable_outcome(
    program: &str,
    path_dirs: &str,
    fallbacks: &[&str],
    home: Option<&Path>,
) -> ResolveOutcome {
    #[cfg(windows)]
    {
        let pathext =
            std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".to_string());
        let dirs: Vec<PathBuf> = std::env::split_paths(path_dirs).collect();
        resolve_windows_outcome(program, &dirs, fallbacks, home, &pathext, |p| {
            std::fs::canonicalize(p).ok()
        })
    }
    #[cfg(not(windows))]
    {
        resolve_unix_outcome(program, path_dirs, fallbacks, home)
    }
}

fn is_explicit_path(program: &str) -> bool {
    let has_drive_prefix = program.len() >= 2
        && program.as_bytes()[0].is_ascii_alphabetic()
        && program.as_bytes()[1] == b':';
    Path::new(program).is_absolute()
        || has_drive_prefix
        || program.contains('/')
        || program.contains('\\')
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
