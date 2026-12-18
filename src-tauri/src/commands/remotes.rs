//! Remote transport (pull/fetch/push/publish/force-push, remote tag+branch deletes) and remote configuration.

use super::{CommandError, blocking};
use crate::git;
use crate::git::types::{
    GitTransportAuthRef, RemoteAccountRef, RemoteInfo, RemoteTagList, RepoForge,
};

/// Resolve transport credentials for one remote. `"."` — git's pseudo-remote
/// for a branch tracking another *local* branch — has no URL and must never
/// reach credential resolution: it would fail with a misleading
/// "Remote '.' was not found" error (or, worse, resolve a credential against
/// the wrong authority). Every transport command routes through this, so no
/// site can forget the rule.
pub(crate) fn transport_cred(
    path: &str,
    remote: &str,
    direction: git::transport_auth::RemoteTransportDirection,
    auth: Option<&GitTransportAuthRef>,
) -> Result<git::transport_auth::TransportCredential, String> {
    if remote == "." {
        return Ok(git::transport_auth::TransportCredential::None);
    }
    git::transport_auth::credential_for_remote(path, remote, direction, auth)
}

/// The remote a tag push targets: the explicit one, else the repo's default
/// push remote, else "origin".
///
/// Git's "." pseudo-remote is rejected from *both* sources, not just the
/// derived one: `push --delete . refs/tags/v1` deletes the local tag and leaves
/// the remote copy for the next fetch to resurrect, so it is never a valid tag
/// operand no matter who supplied it. Branch pushes resolve their remote
/// elsewhere and still accept "." deliberately; a remote branch *delete*
/// refuses it in the write layer, like this.
pub(crate) fn push_remote_or_default(path: &str, remote: Option<String>) -> String {
    remote
        .filter(|r| r != ".")
        .or_else(|| git::forge::default_push_remote(path))
        .unwrap_or_else(|| "origin".to_string())
}

/// List tags advertised by `remote`'s fetch endpoint (`git ls-remote --tags`),
/// read-only and non-interactive with a bounded timeout.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn list_remote_tags(
    path: String,
    remote: Option<String>,
    auth: Option<GitTransportAuthRef>,
) -> Result<RemoteTagList, CommandError> {
    blocking(move || {
        let remote = match remote {
            Some(name) => name,
            None => git::forge::default_push_remote(&path)
                .filter(|r| r != ".")
                .unwrap_or_else(|| "origin".to_string()),
        };
        if remote == "." {
            return Err("Remote '.' is not valid for listing remote tags.".to_string());
        }
        let cred = transport_cred(
            &path,
            &remote,
            git::transport_auth::RemoteTransportDirection::Fetch,
            auth.as_ref(),
        )?;
        git::write::remotes::list_remote_tags(&path, &remote, &cred)
    })
    .await
}

/// Push a tag to `remote` (the default push remote when not given), optionally
/// pinned to that remote's bound GitHub account. The token is resolved
/// server-side via the provider, never passed in from the frontend.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn push_tag(
    path: String,
    name: String,
    remote: Option<String>,
    auth: Option<GitTransportAuthRef>,
) -> Result<String, CommandError> {
    blocking(move || {
        let remote = push_remote_or_default(&path, remote);
        let cred = transport_cred(
            &path,
            &remote,
            git::transport_auth::RemoteTransportDirection::Push,
            auth.as_ref(),
        )?;
        git::write::remotes::push_tag(&path, &name, &remote, &cred)
    })
    .await
}

/// Delete a tag on `remote` (the default push remote when not given),
/// optionally pinned to that remote's bound GitHub account. Token is resolved
/// server-side. Local deletion is the separate [`crate::commands::tags::delete_tag`] —
/// without the remote delete, fetch's `refs/tags/*` import resurrects a locally
/// deleted tag that still exists upstream.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn delete_remote_tag(
    path: String,
    name: String,
    expected_oid: String,
    remote: Option<String>,
    auth: Option<GitTransportAuthRef>,
) -> Result<String, CommandError> {
    blocking(move || {
        let remote = push_remote_or_default(&path, remote);
        let cred = transport_cred(
            &path,
            &remote,
            git::transport_auth::RemoteTransportDirection::Push,
            auth.as_ref(),
        )?;
        git::write::remotes::delete_remote_tag(&path, &remote, &name, &expected_oid, &cred)
    })
    .await
}

/// Delete `branch` on `remote`, optionally pinned to that remote's bound
/// GitHub account. Token is resolved server-side.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn delete_remote_branch(
    path: String,
    remote: String,
    branch: String,
    expected_oid: String,
    auth: Option<GitTransportAuthRef>,
) -> Result<String, CommandError> {
    blocking(move || {
        let cred = transport_cred(
            &path,
            &remote,
            git::transport_auth::RemoteTransportDirection::Push,
            auth.as_ref(),
        )?;
        git::write::remotes::delete_remote_branch(&path, &remote, &branch, &expected_oid, &cred)
    })
    .await
}

/// Force-push a specific `branch` with `--force-with-lease`, optionally pinned
/// to the target remote's bound GitHub account. The account is validated
/// against the branch's push remote, so a stale binding fails loudly instead of
/// pushing with the wrong token. Token is resolved server-side.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn force_push(
    path: String,
    branch: String,
    expected_oid: String,
    route: git::types::ForcePushRouteLease,
    auth: Option<GitTransportAuthRef>,
) -> Result<String, CommandError> {
    blocking(move || {
        git::write::remotes::validate_force_push_route(
            &path,
            &branch,
            &route.remote,
            &route.destination_ref,
            &route.push_endpoint_token,
        )?;
        let cred = transport_cred(
            &path,
            &route.remote,
            git::transport_auth::RemoteTransportDirection::Push,
            auth.as_ref(),
        )?;
        git::write::remotes::force_push(&path, &branch, &expected_oid, &route, &cred)
    })
    .await
}

#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn pull(
    path: String,
    branch: String,
    expected_oid: String,
    auth: Option<GitTransportAuthRef>,
) -> Result<String, CommandError> {
    blocking(move || {
        let (remote, merge_ref) = git::write::remotes::branch_pull_target(&path, &branch)?;
        let cred = transport_cred(
            &path,
            &remote,
            git::transport_auth::RemoteTransportDirection::Fetch,
            auth.as_ref(),
        )?;
        git::write::remotes::pull_branch(&path, &branch, &expected_oid, &remote, &merge_ref, &cred)
    })
    .await
}

/// Fetch + prune every non-skipped remote, each authenticated from its own
/// **fetch URL** (GL-129, git-native): the account lives in that URL's username;
/// `remote_accounts` only says which remotes need inline transport auth.
/// Unlisted remotes fetch through the system credential helpers / SSH. These
/// auth refs never carry tokens — helpers serve git directly, selected by the
/// fetch URL authority and username.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn fetch(
    path: String,
    remote_accounts: Option<Vec<RemoteAccountRef>>,
) -> Result<String, CommandError> {
    blocking(move || {
        let mut cred_by_remote = std::collections::HashMap::new();
        for pair in remote_accounts.unwrap_or_default() {
            // A credential failure is recorded as that remote's failure by the
            // write layer, and the other remotes still fetch.
            match transport_cred(
                &path,
                &pair.remote,
                git::transport_auth::RemoteTransportDirection::Fetch,
                Some(&pair.auth),
            ) {
                Ok(git::transport_auth::TransportCredential::None) => {}
                cred => {
                    cred_by_remote.insert(pair.remote, cred);
                }
            }
        }
        git::write::remotes::fetch(&path, &cred_by_remote)
    })
    .await
}

/// Check that `remote` accepts the credential a fetch would use
/// (`git ls-remote <remote> HEAD`), right after the user saves one in Settings.
/// `auth` is the same non-secret transport ref a fetch sends; no secret crosses
/// IPC. Local-only: a remote repository uses the server's own credentials.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn check_remote_access(
    path: String,
    remote: String,
    auth: Option<GitTransportAuthRef>,
) -> Result<(), CommandError> {
    blocking(move || {
        let cred = transport_cred(
            &path,
            &remote,
            git::transport_auth::RemoteTransportDirection::Fetch,
            auth.as_ref(),
        )?;
        git::write::remotes::check_remote_access(&path, &remote, &cred)
    })
    .await
}

/// Push a specific `branch` (used when it isn't the checked-out branch) to its
/// configured remote, falling back to origin. Token is resolved server-side
/// from the target remote's bound `account`.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn push_branch(
    path: String,
    branch: String,
    expected_oid: String,
    auth: Option<GitTransportAuthRef>,
) -> Result<String, CommandError> {
    blocking(move || {
        let remote = git::write::remotes::branch_push_remote(&path, &branch);
        let cred = transport_cred(
            &path,
            &remote,
            git::transport_auth::RemoteTransportDirection::Push,
            auth.as_ref(),
        )?;
        git::write::remotes::push_branch(&path, &branch, &expected_oid, &cred)
    })
    .await
}

/// Publish a local branch to `upstream` (`remote/branch`) and set upstream in
/// one push. Token is resolved server-side from the target remote's bound
/// `account`.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn publish_branch(
    path: String,
    branch: String,
    expected_oid: String,
    upstream: String,
    remote: Option<String>,
    pr_repository_id: Option<String>,
    auth: Option<GitTransportAuthRef>,
) -> Result<String, CommandError> {
    blocking(move || -> Result<String, CommandError> {
        let resolved_remote =
            git::write::remotes::publish_remote(&path, &upstream, remote.as_deref())?;
        if let Some(expected) = pr_repository_id {
            let (_, ctx) = git::forge::context(&path, None)?;
            ctx.check_pr_repository(&expected)?;
            let endpoints = git::write::remotes::effective_push_endpoints(&path, &resolved_remote)?;
            ctx.check_pr_push_urls(&resolved_remote, &endpoints)?;
        }
        let cred = transport_cred(
            &path,
            &resolved_remote,
            git::transport_auth::RemoteTransportDirection::Push,
            auth.as_ref(),
        )?;
        Ok(git::write::remotes::publish_branch(
            &path,
            &branch,
            &expected_oid,
            &upstream,
            Some(resolved_remote.as_str()),
            &cred,
        )?)
    })
    .await
}

/// Detect the open repo's remote forge for the toolbar provider indicator.
/// A libgit2 read of the configured remotes (no network, no auth probing) —
/// it still opens the repository, so like every other read it runs on the
/// blocking pool (`ipc/commands` spec).
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn repo_forge(path: String) -> Result<RepoForge, CommandError> {
    blocking(move || Ok::<_, CommandError>(git::forge::summary(&path))).await
}

/// List the repo's configured remotes (Repository settings → Remotes). A
/// libgit2 read on the blocking pool, like the other `read.rs` reads.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn list_remotes(path: String) -> Result<Vec<RemoteInfo>, CommandError> {
    blocking(move || git::read::list_remotes(&path)).await
}

/// Add a new remote `name` → `url` (`git remote add`).
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn add_remote(path: String, name: String, url: String) -> Result<String, CommandError> {
    blocking(move || git::write::remotes::add_remote(&path, &name, &url)).await
}

/// Repoint an existing remote at a new `url` (`git remote set-url`).
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn set_remote_url(
    path: String,
    name: String,
    url: String,
) -> Result<String, CommandError> {
    blocking(move || git::write::remotes::set_remote_url(&path, &name, &url)).await
}

/// Rewrite only the HTTPS username used for a remote's git-credential context,
/// preserving distinct fetch/push URL hosts and paths.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn set_remote_username(
    path: String,
    name: String,
    username: Option<String>,
) -> Result<String, CommandError> {
    blocking(move || git::write::remotes::set_remote_username(&path, &name, username.as_deref()))
        .await
}

/// Remove a remote (`git remote remove`).
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn remove_remote(path: String, name: String) -> Result<String, CommandError> {
    blocking(move || git::write::remotes::remove_remote(&path, &name)).await
}

/// Set or clear per-remote forge metadata (`remote.<name>.gitlaneForge` and
/// `remote.<name>.gitlaneWebUrl`) in repository-local `.git/config`.
#[cfg_attr(feature = "desktop", tauri::command)]
pub async fn set_remote_forge_config(
    path: String,
    name: String,
    forge: Option<String>,
    web_url: Option<String>,
) -> Result<(), CommandError> {
    blocking(move || {
        git::write::remotes::set_remote_forge_config(
            &path,
            &name,
            forge.as_deref(),
            web_url.as_deref(),
        )
    })
    .await
}
