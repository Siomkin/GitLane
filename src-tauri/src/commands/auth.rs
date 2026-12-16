//! Credential-helper and provider-token management, plus native provider OAuth sign-in.

use std::path::PathBuf;
use std::sync::Arc;

use tauri::Manager;

use super::{CommandError, blocking, sync};
use crate::git::oauth::types::ProviderOauthProgress;
use crate::git::types::{
    CredentialForgetResult, CredentialSaveResult, ForgeAccount, ForgeAuthStatus, OauthClientStatus,
    ProviderOauthResult, ProviderTokenStatus,
};
use crate::{auth_providers, git};

/// Holds the in-flight native provider OAuth sign-in (GL-139) so
/// [`cancel_provider_oauth_sign_in`] can stop it while it streams progress.
/// Mirrors [`crate::commands::github::SignInState`].
#[derive(Default)]
pub struct OauthState(git::oauth::SignInSlot);

/// The app-data dir holding the per-host OAuth client-id overrides. The two read
/// paths (sign-in, status) take it as `.ok()`: an unresolvable dir has always
/// meant "no override — use the built-in client id", never an error. Only the
/// Settings write reports it.
fn oauth_client_ids_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("failed to resolve app data dir: {e}"))
}

#[tauri::command]
pub async fn forge_auth_statuses() -> Result<Vec<ForgeAuthStatus>, CommandError> {
    blocking(|| Ok::<_, CommandError>(auth_providers::statuses())).await
}

#[tauri::command]
pub async fn forge_account(provider: String) -> Result<Option<ForgeAccount>, CommandError> {
    blocking(move || Ok::<_, CommandError>(auth_providers::account(&provider))).await
}

#[tauri::command]
pub async fn forge_sign_out(provider: String) -> Result<String, CommandError> {
    blocking(move || auth_providers::sign_out(&provider)).await
}

#[tauri::command]
pub async fn approve_https_credential(
    credential_host: String,
    path: Option<String>,
    username: String,
    password: String,
) -> Result<CredentialSaveResult, CommandError> {
    blocking(move || {
        git::credentials::approve_https_credential(
            &credential_host,
            path.as_deref(),
            &username,
            &password,
        )
    })
    .await
}

/// Forget a saved HTTPS credential from the user's Git credential helper
/// (`git credential reject`). This is "forget saved HTTPS credential" — distinct
/// from provider sign-out ([`delete_provider_token`]), which removes a
/// GitLane-owned keychain token. Touches only the helper entry matching this
/// host/path/username.
#[tauri::command]
pub async fn reject_https_credential(
    credential_host: String,
    path: Option<String>,
    username: String,
) -> Result<CredentialForgetResult, CommandError> {
    blocking(move || {
        git::credentials::reject_https_credential(&credential_host, path.as_deref(), &username)
    })
    .await
}

/// Store a provider account's transport token in the OS keychain (GL-132). The
/// `token` is a secret: it is written straight to the keychain and never logged,
/// echoed, or returned — only the non-secret [`ProviderTokenStatus`] comes back.
#[tauri::command]
pub async fn save_provider_token(
    provider: String,
    host: String,
    account_id: String,
    login: String,
    token: String,
) -> Result<ProviderTokenStatus, CommandError> {
    blocking(move || {
        git::provider_tokens::save_provider_token(&provider, &host, &account_id, &login, &token)
    })
    .await
}

/// Delete a GitLane-owned provider token from the keychain — **provider
/// sign-out**. Idempotent; removes only GitLane's own keychain entry and leaves
/// the user's git credential-helper credentials untouched.
#[tauri::command]
pub async fn delete_provider_token(
    provider: String,
    host: String,
    account_id: String,
) -> Result<(), CommandError> {
    blocking(move || git::provider_tokens::delete_provider_token(&provider, &host, &account_id))
        .await
}

/// Whether a keychain token is currently stored for a provider account, without
/// ever returning the token itself.
#[tauri::command]
pub async fn provider_token_status(
    provider: String,
    host: String,
    account_id: String,
    login: String,
) -> Result<ProviderTokenStatus, CommandError> {
    blocking(move || {
        git::provider_tokens::provider_token_status(&provider, &host, &account_id, &login)
    })
    .await
}

/// Probe a self-hosted server's public version endpoint (`GET {webUrl}/api/v1/version`)
/// on explicit user request to detect Gitea or Forgejo. Sends no credentials.
#[tauri::command]
pub async fn probe_remote_forge(
    web_url: String,
) -> Result<crate::git::types::ForgeProbeResult, CommandError> {
    blocking(move || git::forge::probe_remote_forge(&web_url)).await
}

/// Run a native OAuth sign-in for a non-GitHub provider (GL-139) — GitLab's
/// device flow or Bitbucket's PKCE loopback. Streams `provider-oauth-progress`
/// events; the flow is parked in [`OauthState`] so [`cancel_provider_oauth_sign_in`]
/// can stop it. The resolved token is written straight to the OS keychain and
/// never crosses IPC; only the non-secret [`ProviderOauthResult`] comes back.
#[tauri::command]
pub async fn provider_oauth_sign_in(
    app: tauri::AppHandle,
    state: tauri::State<'_, OauthState>,
    provider: String,
    host: String,
) -> Result<ProviderOauthResult, CommandError> {
    let slot = Arc::clone(&state.0);
    // Arm before scheduling, so a Cancel that lands while the worker is queued
    // is still recorded (and one that lands after it finished is not).
    git::oauth::arm_sign_in(&slot);
    blocking(move || {
        // A dropped progress tick must never fail the sign-in itself.
        let progress = |p: &ProviderOauthProgress| {
            crate::events::emit(&app, crate::events::PROVIDER_OAUTH_PROGRESS, p.clone());
        };
        let dir = oauth_client_ids_dir(&app).ok();
        git::oauth::run_sign_in(&progress, dir.as_deref(), &slot, &provider, &host)
    })
    .await
}

/// Terminate an in-flight [`provider_oauth_sign_in`], discarding any device /
/// authorization codes. Instant (lock + flag), so it stays a plain sync command.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri extracts command arguments by value"
)]
pub fn cancel_provider_oauth_sign_in(
    state: tauri::State<'_, OauthState>,
) -> Result<(), CommandError> {
    sync(|| git::oauth::cancel_sign_in(&state.0))
}

/// Whether native OAuth is configured for a provider/host (GL-139) and where its
/// public client id comes from. Never returns the client id itself.
#[tauri::command]
pub async fn oauth_client_status(
    app: tauri::AppHandle,
    provider: String,
    host: String,
) -> Result<OauthClientStatus, CommandError> {
    blocking(move || {
        let dir = oauth_client_ids_dir(&app).ok();
        Ok::<_, CommandError>(git::oauth::client_status(dir.as_deref(), &provider, &host))
    })
    .await
}

/// Drop the cached external-tool probes — git's version gate, `gh` / `origin`
/// capabilities, `glab` presence — so the next operation re-detects each tool
/// (`ipc/commands` spec: availability is re-checked without restart). The
/// frontend calls this before an account add/remove and from the PR-list retry,
/// which is how a tool installed mid-session is seen without a relaunch. Four
/// lock writes, but kept on the `blocking` pool like its neighbours.
#[tauri::command]
pub async fn refresh_tool_probes() -> Result<(), CommandError> {
    blocking(|| {
        git::tool_probes::TOOL_PROBES.invalidate_all();
        Ok::<_, CommandError>(())
    })
    .await
}

/// Set (or clear, when empty) the per-host public OAuth client-id override
/// (GL-139), stored in Rust-owned app-data. The client id is public, not a
/// secret.
#[tauri::command]
pub async fn set_oauth_client_id(
    app: tauri::AppHandle,
    provider: String,
    host: String,
    client_id: String,
) -> Result<(), CommandError> {
    blocking(move || {
        let dir = oauth_client_ids_dir(&app)?;
        git::oauth::set_client_id(&dir, &provider, &host, &client_id)
    })
    .await
}
