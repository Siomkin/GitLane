//! Stdout, env, literal-path, and raw git runners.

use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use super::command::{git_command, git_command_bare, git_output, launch_error};
use super::finish::{failure_message, finish};
use crate::git::clear_repository_local_env;
use crate::shell::{
    MAX_TIMED_STDERR_BYTES, MAX_TIMED_STDOUT_BYTES, TimedOutputError, run_output_with_timeout,
};

/// Run `git -C <repo> <args...>`, returning combined stdout/stderr on success
/// or the error output on a non-zero exit.
pub(in crate::git::write) fn run_git(repo: &str, args: &[&str]) -> Result<String, String> {
    run_git_env(repo, args, &[])
}

/// Run git against the index file at `index` instead of the worktree's own,
/// returning stdout. The variable is set after [`git_command`], which clears it
/// on purpose so that nothing inherited can redirect an ordinary write.
pub(in crate::git::write) fn run_git_with_index_file(
    repo: &str,
    index: &Path,
    args: &[&str],
) -> Result<String, String> {
    let mut cmd = git_command(repo)?;
    cmd.env("GIT_INDEX_FILE", index)
        .args(args)
        .stdin(Stdio::null());
    let output = cmd.output().map_err(launch_error)?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    if output.status.success() {
        return Ok(stdout);
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    Err(failure_message(output.status, &stdout, &stderr, args))
}

/// Run git while accepting specific non-zero exit codes as an idempotent
/// success. This is intentionally narrow: callers must name the exact codes
/// documented by the subcommand (for example, `git config --unset-all`
/// returns 5 when the key is already absent). Every other launch/exit failure
/// still goes through [`finish`] and is surfaced to the user.
pub(in crate::git::write) fn run_git_allow_exit_codes(
    repo: &str,
    args: &[&str],
    allowed: &[i32],
) -> Result<String, String> {
    let output = git_output(repo, args, &[])?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if output
        .status
        .code()
        .is_some_and(|code| allowed.contains(&code))
    {
        return Ok(crate::redact::redact_secrets(
            format!("{stdout}{stderr}").trim(),
        ));
    }
    finish(output.status, &stdout, &stderr, args)
}

/// Run git and return **stdout only, untrimmed**, for callers that parse
/// machine-readable output line by line.
///
/// [`run_git`] concatenates stdout and stderr and trims the result, which is
/// right for the human-facing callers but corrupts porcelain parsing twice
/// over: a warning git wrote to stderr becomes an extra "record", and trimming
/// eats the leading space of the first one (`" M f.txt"` → `"M f.txt"`), which
/// carries meaning — the first status column is the staged half. Failures still
/// go through [`finish`], so error text and redaction are unchanged.
pub(in crate::git::write) fn run_git_stdout(repo: &str, args: &[&str]) -> Result<String, String> {
    run_git_env_stdout(repo, args, &[])
}

/// Like [`run_git_stdout`] but with extra environment variables — used to pin
/// `GIT_AUTHOR_*` while replaying commits with `commit-tree`, whose only output
/// is the new oid.
pub(in crate::git::write) fn run_git_env_stdout(
    repo: &str,
    args: &[&str],
    envs: &[(&str, &str)],
) -> Result<String, String> {
    let output = git_output(repo, args, envs)?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    if output.status.success() {
        return Ok(stdout);
    }
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    finish(output.status, &stdout, &stderr, args)
}

/// Like [`run_git_env_stdout`], but runs `git` in its own process group under
/// `timeout` via [`run_output_with_timeout`] so both Git and any transport
/// descendants (SSH, credential helpers) are terminated and reaped on expiry.
pub(in crate::git::write) fn run_git_env_stdout_with_timeout(
    repo: &str,
    args: &[&str],
    envs: &[(&str, &str)],
    timeout: Duration,
) -> Result<String, String> {
    let mut cmd = git_command(repo)?;
    cmd.args(args);
    for (k, v) in envs {
        cmd.env(k, v);
    }
    clear_repository_local_env(&mut cmd);

    let output =
        run_output_with_timeout(cmd, timeout, MAX_TIMED_STDOUT_BYTES, MAX_TIMED_STDERR_BYTES)
            .map_err(|err| match err {
                TimedOutputError::Launch(io) => launch_error(io),
                TimedOutputError::Read(io) => format!("failed reading git output: {io}"),
                TimedOutputError::StdoutTooLarge(limit) => {
                    format!("git command output exceeded the {limit}-byte limit")
                }
                TimedOutputError::TimedOut => {
                    format!("git command timed out after {}s", timeout.as_secs().max(1))
                }
            })?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    if output.status.success() {
        return Ok(stdout);
    }
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    finish(output.status, &stdout, &stderr, args)
}

/// Run a command whose trailing operands are repository paths, forcing Git to
/// treat every pathspec byte literally. `--` only ends option parsing; without
/// this global mode a real filename such as `:(glob)*` can still expand to
/// unrelated files.
pub(in crate::git::write) fn run_git_literal_paths(
    repo: &str,
    args: &[&str],
) -> Result<String, String> {
    let mut literal_args = Vec::with_capacity(args.len() + 1);
    literal_args.push("--literal-pathspecs");
    literal_args.extend_from_slice(args);
    run_git(repo, &literal_args)
}

/// Like [`run_git`] but with extra environment variables — used to pass a
/// bound account's `GH_TOKEN` through git's credential helper on push.
pub(in crate::git::write) fn run_git_env(
    repo: &str,
    args: &[&str],
    envs: &[(&str, &str)],
) -> Result<String, String> {
    let output = git_output(repo, args, envs)?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();

    finish(output.status, &stdout, &stderr, args)
}

/// Run a network-facing git command and redact its successful diagnostics
/// before returning them across IPC. Low-level [`run_git`] deliberately keeps
/// successful output byte-for-byte (apart from trimming) because many callers
/// parse it as machine data.
pub(in crate::git::write) fn run_git_env_redacted(
    repo: &str,
    args: &[&str],
    envs: &[(&str, &str)],
) -> Result<String, String> {
    run_git_env(repo, args, envs).map(|output| crate::redact::redact_secrets(&output))
}

/// Run git and return stdout byte-for-byte on success. This is reserved for
/// NUL-delimited machine output where [`run_git`]'s user-facing whitespace trim
/// would corrupt a leading-space path.
pub(in crate::git::write) fn run_git_stdout_raw(
    repo: &str,
    args: &[&str],
) -> Result<Vec<u8>, String> {
    let output = git_output(repo, args, &[])?;
    if output.status.success() {
        return Ok(output.stdout);
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    Err(failure_message(output.status, &stdout, &stderr, args))
}

/// Like [`run_git_stdout_raw`], but treat the listed non-zero exit codes as
/// success and still return stdout bytes untouched. Used for `git diff
/// --no-index`, which exits 1 when the files differ (the useful case). Does
/// **not** UTF-8-decode, concatenate stderr, or trim — patch bytes stay
/// faithful.
pub(in crate::git::write) fn run_git_stdout_raw_allow_exit_codes(
    repo: &str,
    args: &[&str],
    allowed: &[i32],
) -> Result<Vec<u8>, String> {
    let output = git_output(repo, args, &[])?;
    if output.status.success()
        || output
            .status
            .code()
            .is_some_and(|code| allowed.contains(&code))
    {
        return Ok(output.stdout);
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    Err(failure_message(output.status, &stdout, &stderr, args))
}

/// Run `git <args>` **without** `-C <repo>`. Returns combined stdout/stderr on
/// success or the error output on a non-zero exit.
pub(in crate::git::write) fn run_git_bare(args: &[&str]) -> Result<String, String> {
    let output = git_command_bare(args)?.output().map_err(launch_error)?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();

    finish(output.status, &stdout, &stderr, args)
}
