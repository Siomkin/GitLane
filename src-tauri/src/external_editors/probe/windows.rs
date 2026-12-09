//! Windows executable extension normalization, batch-script rejection, and
//! PATHEXT resolution. Kept platform-free so Unix unit tests exercise the same
//! boundary rules as Windows.

use super::{ResolveOutcome, expand_fallback_path, is_explicit_path};
use std::path::{Path, PathBuf};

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
pub(in crate::external_editors) fn is_shell_script_target(path: &Path) -> bool {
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
pub(in crate::external_editors) fn is_windows_native_executable(path: &Path) -> bool {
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
pub(in crate::external_editors) fn resolve_windows_outcome<F>(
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
