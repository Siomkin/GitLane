//! Turn a failed `ssh` session into the error the user sees
//! (`remote/ssh-repos`: host trust is the user's call, never overridden). Every
//! failure is `remoteUnavailable`, names the host, and carries a stable `code`
//! the frontend picks copy by.

use super::bootstrap::{BOOTSTRAP_EXEC, BOOTSTRAP_STARTED, INIT_FAILED_PREFIX};
use crate::git::types::{CommandError, CommandErrorKind};

pub const SSH_AUTH_REQUIRED: &str = "sshAuthRequired";
pub const SSH_HOST_KEY: &str = "sshHostKey";
pub const UNREACHABLE: &str = "unreachable";
pub const DISCONNECTED: &str = "disconnected";
pub const UNSUPPORTED_PLATFORM: &str = "unsupportedPlatform";
pub const AGENT_INSTALL: &str = "agentInstall";
pub const SSH_INIT_COMMAND_FAILED: &str = "sshInitCommandFailed";

pub fn unavailable(code: &str, message: String) -> CommandError {
    CommandError::new(CommandErrorKind::RemoteUnavailable, message).with_code(code)
}

/// The session ended while requests were waiting, or a request found it closed.
pub fn disconnected(host: &str) -> CommandError {
    unavailable(DISCONNECTED, format!("The connection to {host} was lost."))
}

/// Classify why `ssh` exited before the agent said hello, from its stderr.
pub fn classify(host: &str, stderr: &str) -> CommandError {
    let text = stderr.to_ascii_lowercase();
    let detail = last_line(stderr);
    if text.contains("remote host identification has changed") {
        return unavailable(
            SSH_HOST_KEY,
            format!(
                "{host}'s host key has changed since this computer last connected. That \
                 happens when the server is reinstalled, but it can also mean someone is \
                 intercepting the connection. GitLane won't connect until the old key is \
                 removed from your known hosts."
            ),
        );
    }
    if text.contains("host key verification failed")
        || text.contains("host key for")
        || text.contains("no matching host key")
    {
        return unavailable(
            SSH_HOST_KEY,
            format!("GitLane didn't connect because {host}'s host key wasn't trusted."),
        );
    }
    if text.contains("permission denied")
        || text.contains("too many authentication failures")
        || text.contains("no more authentication methods")
    {
        return unavailable(
            SSH_AUTH_REQUIRED,
            format!(
                "{host} didn't accept the sign-in. Check the user name, and your key, \
                 password or passphrase.{}",
                detail.map(|d| format!(" ({d})")).unwrap_or_default()
            ),
        );
    }
    unavailable(
        UNREACHABLE,
        match detail {
            Some(d) => format!("Could not connect to {host}: {d}"),
            None => format!("Could not connect to {host}."),
        },
    )
}

/// Classify why a bootstrapped `ssh` session exited before the agent said
/// hello. Inspects bootstrap sentinels first so init-command or post-exec
/// failures are never misclassified as SSH authentication or host-key errors.
pub fn classify_bootstrap(host: &str, stderr: &str) -> CommandError {
    let init_rc = stderr
        .lines()
        .map(str::trim)
        .rev()
        .find_map(|line| line.strip_prefix(INIT_FAILED_PREFIX))
        .map(str::trim);
    let started = stderr.lines().any(|line| line.trim() == BOOTSTRAP_STARTED);
    let exec_reached = stderr.lines().any(|line| line.trim() == BOOTSTRAP_EXEC);
    let detail = last_non_sentinel_line(stderr);

    if let Some(rc) = init_rc {
        return unavailable(
            SSH_INIT_COMMAND_FAILED,
            match (rc.is_empty(), detail) {
                (false, Some(d)) => format!("The init command for {host} failed (exit {rc}): {d}"),
                (false, None) => format!("The init command for {host} failed (exit {rc})."),
                (true, Some(d)) => format!("The init command for {host} failed: {d}"),
                (true, None) => {
                    format!("The init command for {host} failed before the GitLane agent started.")
                }
            },
        );
    }
    if started && !exec_reached {
        return unavailable(
            SSH_INIT_COMMAND_FAILED,
            match detail {
                Some(d) => format!("The init command for {host} failed: {d}"),
                None => {
                    format!("The init command for {host} failed before the GitLane agent started.")
                }
            },
        );
    }
    if exec_reached {
        let why = super::install::script_error(stderr)
            .map(crate::redact::redact_secrets)
            .or(detail);
        return unavailable(
            AGENT_INSTALL,
            match why {
                Some(d) => format!("Could not start the GitLane agent on {host}: {d}"),
                None => format!("Could not start the GitLane agent on {host}."),
            },
        );
    }
    classify(host, stderr)
}

fn is_bootstrap_sentinel(line: &str) -> bool {
    line == BOOTSTRAP_STARTED || line == BOOTSTRAP_EXEC || line.starts_with(INIT_FAILED_PREFIX)
}

fn last_non_sentinel_line(stderr: &str) -> Option<String> {
    stderr
        .lines()
        .map(str::trim)
        .rfind(|l| !l.is_empty() && !is_bootstrap_sentinel(l))
        .map(crate::redact::redact_secrets)
}

fn last_line(stderr: &str) -> Option<String> {
    stderr
        .lines()
        .map(str::trim)
        .rfind(|l| !l.is_empty())
        .map(crate::redact::redact_secrets)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn code(stderr: &str) -> String {
        let err = classify("devbox", stderr);
        assert_eq!(err.kind, CommandErrorKind::RemoteUnavailable);
        assert!(err.message.contains("devbox"), "{}", err.message);
        err.code.unwrap()
    }

    #[test]
    fn classifies_real_ssh_failures() {
        assert_eq!(
            code(
                "No ED25519 host key is known for devbox and you have requested strict checking.\r\nHost key verification failed.\r\n"
            ),
            SSH_HOST_KEY
        );
        assert_eq!(
            code("@@@@@@@@@@@\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\n"),
            SSH_HOST_KEY
        );
        assert_eq!(
            code("siomkin@192.168.1.7: Permission denied (publickey,password).\r\n"),
            SSH_AUTH_REQUIRED
        );
        assert_eq!(
            code("Received disconnect from 10.0.0.1 port 22:2: Too many authentication failures\n"),
            SSH_AUTH_REQUIRED
        );
        assert_eq!(
            code("ssh: connect to host 127.0.0.1 port 22: Connection refused\r\n"),
            UNREACHABLE
        );
        assert_eq!(
            code(
                "ssh: Could not resolve hostname nope: nodename nor servname provided, or not known\r\n"
            ),
            UNREACHABLE
        );
        assert_eq!(code(""), UNREACHABLE);
    }

    #[test]
    fn a_changed_key_is_told_apart_from_an_untrusted_one() {
        let changed = classify(
            "devbox",
            "WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!\n",
        );
        assert!(
            changed.message.contains("has changed"),
            "{}",
            changed.message
        );
        let declined = classify("devbox", "Host key verification failed.\n");
        assert!(
            declined.message.contains("wasn't trusted"),
            "{}",
            declined.message
        );
    }

    #[test]
    fn classify_bootstrap_separates_init_failure_from_ssh_auth_and_redacts() {
        let stderr = format!(
            "{BOOTSTRAP_STARTED}\n/etc/setproxy: Permission denied\n{INIT_FAILED_PREFIX}1\n"
        );
        let err = classify_bootstrap("devbox", &stderr);
        assert_eq!(err.kind, CommandErrorKind::RemoteUnavailable);
        assert_eq!(err.code.as_deref(), Some(SSH_INIT_COMMAND_FAILED));
        assert!(err.message.contains("devbox"), "{}", err.message);
        assert!(err.message.contains("exit 1"), "{}", err.message);
        assert!(err.message.contains("Permission denied"), "{}", err.message);

        let with_secret = format!(
            "{BOOTSTRAP_STARTED}\ncurl: http://alice:topsecret@proxy.corp:8080 refused\n{INIT_FAILED_PREFIX}22\n"
        );
        let redacted = classify_bootstrap("devbox", &with_secret);
        assert_eq!(redacted.code.as_deref(), Some(SSH_INIT_COMMAND_FAILED));
        assert!(
            !redacted.message.contains("topsecret"),
            "{}",
            redacted.message
        );
        assert!(
            redacted.message.contains("alice:***"),
            "{}",
            redacted.message
        );
    }

    #[test]
    fn classify_bootstrap_handles_cleared_trap_post_exec_and_plain_ssh_errors() {
        let cleared_trap = format!("{BOOTSTRAP_STARTED}\nsetproxy: not found\n");
        let err = classify_bootstrap("devbox", &cleared_trap);
        assert_eq!(err.code.as_deref(), Some(SSH_INIT_COMMAND_FAILED));
        assert!(
            err.message.contains("setproxy: not found"),
            "{}",
            err.message
        );

        let exec_failed = format!(
            "{BOOTSTRAP_STARTED}\n{BOOTSTRAP_EXEC}\nsh: /home/u/.gitlane-server/1.4.0/gitlane-agent: Permission denied\n"
        );
        let err = classify_bootstrap("devbox", &exec_failed);
        assert_eq!(err.code.as_deref(), Some(AGENT_INSTALL));
        assert!(err.message.contains("Permission denied"), "{}", err.message);

        let ssh_auth = "me@devbox: Permission denied (publickey).\n";
        let err = classify_bootstrap("devbox", ssh_auth);
        assert_eq!(err.code.as_deref(), Some(SSH_AUTH_REQUIRED));
    }
}
