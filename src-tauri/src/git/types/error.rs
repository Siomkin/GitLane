//! The one error shape that crosses IPC (`ipc/commands` spec, GL audit).
//!
//! Every `#[tauri::command]` rejects with a serialised [`CommandError`]: a
//! closed `kind` the frontend branches on, a human-readable `message`, and
//! optional structured context. Classification happens here in Rust, next to
//! the process that observed the failure, so the frontend never has to parse
//! `git`/`gh` text to decide what went wrong — it only formats copy.
//!
//! Internal error types (`GithubError`, `HttpError`, `SecretError`,
//! `RepoOpenError`, the forge `CaptureError`, the write layer's `String`
//! diagnostics) convert into this type via `From`; the conversions are the
//! single place their category is decided.

use serde::{Deserialize, Serialize};

use super::repo::{RepoOpenError, RepoOpenErrorKind};

/// Closed set of failure categories the frontend may branch on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CommandErrorKind {
    /// The `git` CLI reported a failure that fits no more specific category.
    Git,
    /// A repository hook refused the operation; `hook` names it when known.
    HookRejected,
    /// A credential was missing, refused, or lacks permission.
    Auth,
    /// The remote could not be reached (DNS, connection, TLS, host key).
    Network,
    /// A leased write found the repository changed since the preview.
    StaleLease,
    /// `.git/index.lock` exists and blocks the index write.
    IndexLock,
    /// The operation left (or found) the repository mid-conflict.
    Conflict,
    /// The path exists but is not a git repository.
    NotARepository,
    /// The path no longer exists on disk.
    MissingPath,
    /// A forge provider (`gh`, `glab`, REST, `origin`) failed for a reason
    /// other than auth/network.
    Forge,
    /// The command acts on this computer and cannot run for a repository opened
    /// over SSH (remote-ssh-repos); the UI disables it for remote tabs.
    UnsupportedOnRemote,
    /// The repository's SSH host could not be reached, refused the session, or
    /// dropped it mid-request. `message` names the host; `code` says why.
    RemoteUnavailable,
    /// Anything else — unexpected, bug, or unclassified internal failure.
    Internal,
}

/// The serialised IPC error. Field names are camelCase on the wire; optional
/// context fields are omitted when absent so the JSON stays small.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandError {
    pub kind: CommandErrorKind,
    /// Finer sub-category within `kind` (e.g. `sshPublickey` under `auth`),
    /// stable identifiers the frontend picks copy by.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    /// Human-readable, already redacted. For hook rejections this is the hook's
    /// own reason lines with task-runner noise removed.
    pub message: String,
    /// Full redacted output when `message` is a summary of it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// The hook that refused the operation (`pre-commit`, `commit-msg`, …).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hook: Option<String>,
    /// The path the failure concerns, for `missingPath` / `notARepository`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// For a multi-remote fetch: each remote that failed, with the code its
    /// own output classified to, so the UI picks copy per remote.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub remote_failures: Vec<RemoteFailure>,
    /// The username a credential helper returned instead of the saved one
    /// (`auth` / `credentialShadowed`), so the UI can offer to forget that
    /// entry. A username, never a secret.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credential_username: Option<String>,
}

/// One failed remote of a fetch and the transport `code` its output
/// classified to (`credentialsMissing`, `unreachable`, …), if any.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFailure {
    pub remote: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
}

/// A fetch that failed for at least one remote: the combined, per-remote
/// labelled output plus each failed remote's own classification.
#[derive(Debug)]
pub struct FetchFailure {
    pub output: String,
    pub remotes: Vec<RemoteFailure>,
}

/// A failure before any remote ran (listing remotes, an unsafe name).
impl From<String> for FetchFailure {
    fn from(output: String) -> Self {
        Self {
            output,
            remotes: Vec::new(),
        }
    }
}

/// The combined output is classified as a whole (its kind/code as before);
/// the per-remote codes ride along so the copy need not re-derive them.
impl From<FetchFailure> for CommandError {
    fn from(failure: FetchFailure) -> Self {
        let mut error = crate::git::write::classify::classify_failure(&failure.output);
        error.remote_failures = failure.remotes;
        error
    }
}

impl CommandError {
    /// A bare error of `kind` with no extra context.
    pub fn new(kind: CommandErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            code: None,
            message: message.into(),
            detail: None,
            hook: None,
            path: None,
            remote_failures: Vec::new(),
            credential_username: None,
        }
    }

    /// Shorthand for the catch-all category.
    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(CommandErrorKind::Internal, message)
    }

    /// Attach a sub-category code.
    pub fn with_code(mut self, code: impl Into<String>) -> Self {
        self.code = Some(code.into());
        self
    }

    /// Run every text field through secret redaction. Applied once at the
    /// command boundary (`commands::blocking` / `commands::sync`) so no
    /// producer can leak a credential by forgetting its own redaction.
    pub fn redacted(mut self) -> Self {
        self.message = crate::redact::redact_secrets(&self.message);
        self.detail = self
            .detail
            .map(|detail| crate::redact::redact_secrets(&detail));
        self
    }
}

impl std::fmt::Display for CommandError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for CommandError {}

/// The write layer's diagnostics are `String`s produced next to the `git`
/// subprocess; classifying them here keeps that layer message-typed while the
/// category still originates in Rust.
impl From<String> for CommandError {
    fn from(message: String) -> Self {
        crate::git::write::classify::classify_failure(&message)
    }
}

impl From<&str> for CommandError {
    fn from(message: &str) -> Self {
        Self::from(message.to_string())
    }
}

impl From<RepoOpenError> for CommandError {
    fn from(error: RepoOpenError) -> Self {
        let kind = match error.kind {
            RepoOpenErrorKind::Missing => CommandErrorKind::MissingPath,
            RepoOpenErrorKind::NotARepository => CommandErrorKind::NotARepository,
            RepoOpenErrorKind::Other => CommandErrorKind::Internal,
        };
        Self {
            kind,
            code: None,
            message: error.message,
            detail: None,
            hook: None,
            path: Some(error.path),
            remote_failures: Vec::new(),
            credential_username: None,
        }
    }
}

/// libgit2 read failures: only "not a repository" is a user-actionable
/// category; everything else is internal. An OS-class error is *not* mapped to
/// `missingPath` — it also covers EACCES, EMFILE and EIO on a repo that is still
/// there. Whether the path is really gone is decided by the frontend's
/// `openRepo` re-probe (`repo/missing.ts`), which reads a `RepoOpenError`.
impl From<git2::Error> for CommandError {
    fn from(error: git2::Error) -> Self {
        let kind = match (error.class(), error.code()) {
            (git2::ErrorClass::Repository, git2::ErrorCode::NotFound) => {
                CommandErrorKind::NotARepository
            }
            _ => CommandErrorKind::Internal,
        };
        Self::new(kind, error.message())
    }
}

impl From<super::RepoFileTextError> for CommandError {
    fn from(error: super::RepoFileTextError) -> Self {
        match error {
            super::RepoFileTextError::Missing(message) => {
                Self::internal(message).with_code("fileMissing")
            }
            super::RepoFileTextError::Read(error) => error.into(),
        }
    }
}

impl From<crate::secrets::SecretError> for CommandError {
    fn from(error: crate::secrets::SecretError) -> Self {
        Self::internal(error.0).with_code("keychain")
    }
}

impl From<crate::git::oauth::http::HttpError> for CommandError {
    fn from(error: crate::git::oauth::http::HttpError) -> Self {
        use crate::git::oauth::http::HttpError;
        match &error {
            HttpError::Transport(_) => {
                Self::new(CommandErrorKind::Network, error.to_string()).with_code("transport")
            }
            HttpError::ResponseTooLarge { .. } => {
                Self::new(CommandErrorKind::Forge, error.to_string()).with_code("responseTooLarge")
            }
        }
    }
}

impl From<crate::git::forge::GithubError> for CommandError {
    fn from(error: crate::git::forge::GithubError) -> Self {
        use crate::git::forge::GithubError as E;
        let error = match error {
            E::Capture(capture) => return capture.into(),
            other => other,
        };
        let message = error.to_ipc_string();
        let (kind, code) = match &error {
            E::ProviderUnavailable { .. } => (CommandErrorKind::Forge, "providerUnavailable"),
            E::UnsupportedVersion { .. } => (CommandErrorKind::Forge, "unsupportedVersion"),
            E::GhUnusable { .. } => (CommandErrorKind::Forge, "providerUnusable"),
            E::UnsupportedForge { .. } => (CommandErrorKind::Forge, "unsupportedForge"),
            E::UnsupportedOnRemote { .. } => {
                (CommandErrorKind::UnsupportedOnRemote, "unsupportedOnRemote")
            }
            E::NotAuthenticated { .. } => (CommandErrorKind::Auth, "notAuthenticated"),
            E::RepositoryNotFound { .. } => (CommandErrorKind::Forge, "repositoryNotFound"),
            E::HostMismatch { .. } => (CommandErrorKind::Auth, "hostMismatch"),
            E::PermissionDenied { .. } => (CommandErrorKind::Auth, "permissionDenied"),
            E::RateLimited { .. } => (CommandErrorKind::Forge, "rateLimited"),
            E::Network(_) => (CommandErrorKind::Network, "unreachable"),
            E::InvalidResponse(_) => (CommandErrorKind::Forge, "invalidResponse"),
            E::CommandFailed(_) => (CommandErrorKind::Forge, "commandFailed"),
            E::Capture(_) => unreachable!("converted above"),
        };
        Self::new(kind, message).with_code(code)
    }
}
