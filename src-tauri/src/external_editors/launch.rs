//! Direct detached process spawning for configured external editors.

use super::probe::{ResolveOutcome, resolve_executable_outcome};
use super::template;
use crate::shell;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// Whether `Command::new` requires a pre-resolved executable path.
/// On Windows this is mandatory so `Command::new` never falls back to
/// `CreateProcessW` / `SearchPathW` on an unnormalized path that could resolve
/// to a `.cmd`/`.bat` batch file and route through `cmd.exe`.
#[derive(Clone, Copy)]
pub(super) enum LaunchResolutionPolicy {
    #[cfg_attr(
        all(not(windows), not(test)),
        expect(
            dead_code,
            reason = "Windows requires a pre-resolved executable; unit tests cover it everywhere"
        )
    )]
    RequireResolved,
    #[cfg_attr(
        all(windows, not(test)),
        expect(
            dead_code,
            reason = "Unix allows raw program fallback when unresolved; unit tests cover it everywhere"
        )
    )]
    AllowUnresolvedProgram,
}

impl LaunchResolutionPolicy {
    const fn platform_default() -> Self {
        #[cfg(windows)]
        {
            Self::RequireResolved
        }
        #[cfg(not(windows))]
        {
            Self::AllowUnresolvedProgram
        }
    }
}

/// Build the `Command` for launching an external editor without executing it,
/// parameterized on `path_dirs` and `home` for deterministic unit testing.
pub(super) fn build_command_in(
    workdir: &Path,
    file: &Path,
    command_template: &str,
    fallback_paths: &[&str],
    line: Option<u32>,
    path_dirs: &str,
    home: Option<&Path>,
) -> Result<(Command, String), String> {
    let expanded = template::expand(command_template, file, workdir, line)?;
    let outcome = resolve_executable_outcome(&expanded.program, path_dirs, fallback_paths, home);
    build_command_from_outcome(
        workdir,
        expanded,
        outcome,
        path_dirs,
        LaunchResolutionPolicy::platform_default(),
    )
}

pub(super) fn build_command_from_outcome(
    workdir: &Path,
    expanded: template::ExpandedCommand,
    outcome: ResolveOutcome,
    path_dirs: &str,
    policy: LaunchResolutionPolicy,
) -> Result<(Command, String), String> {
    let program_path = match outcome {
        ResolveOutcome::Executable(path) => path,
        ResolveOutcome::BatchScript => return Err(batch_target_error(&expanded.program)),
        ResolveOutcome::NotFound => match policy {
            LaunchResolutionPolicy::RequireResolved => {
                return Err(not_found_error(&expanded.program));
            }
            LaunchResolutionPolicy::AllowUnresolvedProgram => PathBuf::from(&expanded.program),
        },
    };
    let mut cmd = Command::new(&program_path);
    cmd.args(&expanded.args)
        .current_dir(workdir)
        .env("PATH", path_dirs)
        .envs(expanded.env)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    shell::hide_console(&mut cmd);
    Ok((cmd, expanded.program))
}

/// Spawn the configured external editor directly via `std::process::Command`
/// (never via `sh -c` or `cmd /C`) and detach immediately.
pub fn launch_editor(
    workdir: &Path,
    file: &Path,
    command_template: &str,
    fallback_paths: &[&str],
    line: Option<u32>,
) -> Result<(), String> {
    let path_dirs = shell::path();
    let home = std::env::home_dir();
    let (mut cmd, program) = build_command_in(
        workdir,
        file,
        command_template,
        fallback_paths,
        line,
        &path_dirs,
        home.as_deref(),
    )?;
    let mut child = cmd
        .spawn()
        .map_err(|err| format_spawn_error(&program, &err))?;
    // Reap the child in a background thread so short-lived CLI launchers
    // (e.g. `code --goto`) do not leave unreaped zombies on Unix while keeping
    // the IPC call non-blocking.
    let _ = std::thread::Builder::new()
        .name("external-editor-reap".into())
        .spawn(move || {
            let _ = child.wait();
        });
    Ok(())
}

fn batch_target_error(program: &str) -> String {
    format!(
        "Refusing to launch '{program}': Windows batch scripts (.cmd/.bat) route arguments through cmd.exe. Configure the native executable instead."
    )
}

fn not_found_error(program: &str) -> String {
    format!(
        "Could not find external editor executable '{program}'. Check External Editors in Settings."
    )
}

fn format_spawn_error(program: &str, err: &std::io::Error) -> String {
    if err.kind() == std::io::ErrorKind::NotFound {
        not_found_error(program)
    } else {
        format!("Failed to launch external editor '{program}': {err}")
    }
}
