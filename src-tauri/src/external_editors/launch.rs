//! Direct detached process spawning for configured external editors.

use super::probe::resolve_executable;
use super::template;
use crate::shell;
use std::path::Path;
use std::process::{Command, Stdio};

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
    let resolved = resolve_executable(&expanded.program, path_dirs, fallback_paths, home);
    let mut cmd = Command::new(
        resolved
            .as_deref()
            .unwrap_or_else(|| Path::new(&expanded.program)),
    );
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
    cmd.spawn()
        .map_err(|err| format_spawn_error(&program, &err))?;
    Ok(())
}

fn format_spawn_error(program: &str, err: &std::io::Error) -> String {
    if err.kind() == std::io::ErrorKind::NotFound {
        format!(
            "Could not find external editor executable '{program}'. Check External Editors in Settings."
        )
    } else {
        format!("Failed to launch external editor '{program}': {err}")
    }
}
