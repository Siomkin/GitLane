//! Origin CLI session identity. `origin auth status` is plaintext (no `--json`);
//! GitLane keeps only the Account line and never persists the Token line. The
//! Settings whoami runs it through the bounded `probe_origin`
//! (`auth_providers/status.rs`), like every other provider's.

use crate::git::types::ForgeAccount;

/// Parse `origin auth status` plaintext. Only the `Account:` value is kept.
pub(crate) fn parse_auth_status(text: &str) -> Option<ForgeAccount> {
    for line in text.lines() {
        let Some((label, value)) = line.split_once(':') else {
            continue;
        };
        if !label.trim().eq_ignore_ascii_case("account") {
            continue;
        }
        let username = value.trim();
        if username.is_empty() || username == "-" {
            return None;
        }
        return Some(ForgeAccount {
            username: username.to_string(),
            name: None,
        });
    }
    None
}
