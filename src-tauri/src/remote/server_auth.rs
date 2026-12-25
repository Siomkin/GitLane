//! What to do on the server when a remote repository's fetch, pull or push
//! fails authentication (`remote/ssh-repos`: "No credentials on the server").
//! Git there uses the server's own credentials, so every fix happens there —
//! never with this computer's accounts.

use crate::git::types::{CommandError, CommandErrorKind};

/// Commands that authenticate to the repository's remote over git transport.
pub const TRANSPORT_COMMANDS: &[&str] = &[
    "fetch",
    "pull",
    "push_branch",
    "publish_branch",
    "force_push",
    "push_tag",
    "delete_remote_tag",
    "delete_remote_branch",
];

/// `err` with the server-side fix appended, when it is an auth failure.
/// `forge_kind` is the remote's forge key (`"github"`, `"gitlab"`, …) and
/// `remote_host` its host, both read from the server's remote configuration.
pub fn with_hint(
    mut err: CommandError,
    server: &str,
    forge_kind: Option<&str>,
    remote_host: Option<&str>,
) -> CommandError {
    if err.kind != CommandErrorKind::Auth {
        return err;
    }
    let target = remote_host.unwrap_or("the remote");
    // The host comes from the server's remote config and lands in a command to copy.
    let plain = remote_host.filter(|h| {
        !h.is_empty()
            && h.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
    });
    let login = match (forge_kind, plain) {
        (Some("github"), Some(host)) => format!("run `gh auth login --hostname {host}` there, "),
        (Some("gitlab"), Some(host)) => format!("run `glab auth login --hostname {host}` there, "),
        _ => String::new(),
    };
    err.message = format!(
        "{}\n\nGit on {server} could not authenticate to {target}. To fix it on {server}: \
         {login}set up a git credential helper there, or switch the remote to an SSH URL. \
         The terminal opens on {server}.",
        err.message.trim_end()
    );
    err
}
