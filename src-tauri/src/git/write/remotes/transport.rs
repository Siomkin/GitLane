//! Running a git network command under a resolved transport credential — the
//! bridge's `-c` config and env, merged into one invocation.

use std::time::Duration;

use super::super::cli::{
    run_git_allow_exit_codes, run_git_env_redacted, run_git_env_stdout_with_timeout,
};
use super::super::operands::ensure_operand;
use crate::git::credential_bridge::{self, GitInvocation};
use crate::git::transport_auth::TransportCredential;

/// Bounded timeout for non-interactive background remote tag probes.
pub(super) const REMOTE_TAG_PROBE_TIMEOUT: Duration = Duration::from_secs(15);

const NON_INTERACTIVE_SSH_COMMAND: &str = "ssh -o BatchMode=yes -o ConnectTimeout=10";

/// Run a git network command under a resolved [`TransportCredential`]: prepend
/// the bridge's `-c` config and apply its env. `None`/`Gh`/`Glab` carry no env:
/// `Gh`'s pinned token is exported only to its helper's `gh` child, never to git's
/// environment or a hook's.
pub(in crate::git::write) fn run_transport(
    repo: &str,
    cred: &TransportCredential,
    command: &[&str],
) -> Result<String, String> {
    let inv = credential_bridge::git_invocation(cred)?;
    run_invocation(repo, &inv, command)
}

fn run_invocation(repo: &str, inv: &GitInvocation, command: &[&str]) -> Result<String, String> {
    let (args, env) = merge_invocation(inv, command);
    run_git_env_redacted(repo, &args_refs(&args), &env_refs(&env))
}

/// Run a read-only git network probe in strictly non-interactive mode, returning
/// stdout only and enforcing `timeout`.
///
/// Suppresses external SSH/Git askpass helpers so background probes never pop
/// GUI prompts or hang waiting for passphrases, while preserving GitLane's own
/// non-interactive `ProviderToken` askpass broker when active.
pub(super) fn run_transport_stdout_non_interactive(
    repo: &str,
    cred: &TransportCredential,
    command: &[&str],
    timeout: Duration,
) -> Result<String, String> {
    let inv = credential_bridge::git_invocation(cred)?;
    let (mut args, mut env) = merge_invocation(&inv, &[]);

    if !matches!(cred, TransportCredential::ProviderToken(_)) {
        args.push("-c".to_string());
        args.push("core.askPass=".to_string());
        env.push(("GIT_ASKPASS".to_string(), String::new()));
    }

    if !has_custom_ssh_command(repo) {
        args.push("-c".to_string());
        args.push(format!("core.sshCommand={NON_INTERACTIVE_SSH_COMMAND}"));
    }

    args.extend(command.iter().map(|s| (*s).to_string()));
    env.push(("SSH_ASKPASS".to_string(), String::new()));
    env.push(("SSH_ASKPASS_REQUIRE".to_string(), "never".to_string()));

    run_git_env_stdout_with_timeout(repo, &args_refs(&args), &env_refs(&env), timeout)
}

fn has_custom_ssh_command(repo: &str) -> bool {
    if std::env::var_os("GIT_SSH_COMMAND").is_some_and(|v| !v.is_empty()) {
        return true;
    }
    run_git_allow_exit_codes(repo, &["config", "--get", "core.sshCommand"], &[1])
        .is_ok_and(|value| !value.trim().is_empty())
}

/// The production push under an invocation a test built, so it needs no OS keychain.
/// Unix-only like its one caller, the hook-boundary test.
#[cfg(all(test, unix))]
pub(crate) fn run_push_under(
    repo: &str,
    inv: &GitInvocation,
    remote: &str,
    refspecs: &[&str],
) -> Result<String, String> {
    ensure_operand(remote)?;
    run_invocation(repo, inv, &args_refs(&push_command(remote, &[], refspecs)))
}

fn merge_invocation(inv: &GitInvocation, command: &[&str]) -> (Vec<String>, Vec<(String, String)>) {
    let mut args = inv.config.clone();
    args.extend(command.iter().map(|s| (*s).to_string()));
    (args, inv.env.clone())
}

fn args_refs(args: &[String]) -> Vec<&str> {
    args.iter().map(String::as_str).collect()
}

fn env_refs(env: &[(String, String)]) -> Vec<(&str, &str)> {
    env.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect()
}

/// Build a single-ref push whose behavior cannot be widened by inherited
/// `push.followTags` or `remote.<name>.mirror` configuration. `--no-mirror`
/// does not override a remote's configured mirror mode on supported Git
/// versions, so pin that setting with command-scoped config instead.
fn push_command(remote: &str, options: &[&str], refspecs: &[&str]) -> Vec<String> {
    let mirror_remote = if remote == "." { "origin" } else { remote };
    let mut command = vec![
        "-c".to_string(),
        "push.followTags=false".to_string(),
        "-c".to_string(),
        format!("remote.{mirror_remote}.mirror=false"),
        "push".to_string(),
        "--no-follow-tags".to_string(),
    ];
    command.extend(options.iter().map(|value| (*value).to_string()));
    command.push(remote.to_string());
    command.extend(refspecs.iter().map(|value| (*value).to_string()));
    command
}

pub(super) fn run_push(
    repo: &str,
    cred: &TransportCredential,
    remote: &str,
    options: &[&str],
    refspecs: &[&str],
) -> Result<String, String> {
    // The remote may come from unguarded config (`branch.<name>.pushRemote`, `remote.pushDefault`).
    ensure_operand(remote)?;
    let command = push_command(remote, options, refspecs);
    run_transport(repo, cred, &args_refs(&command))
}
