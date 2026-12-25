//! The Tauri command layer, one module per domain (GL-360). Each command here
//! is registered in `lib.rs`'s single path-qualified `generate_handler!` list.
//!
//! Every command rejects with a [`CommandError`] (`ipc/commands` spec): the
//! [`blocking`] / [`sync`] adapters below are the one place an internal error
//! becomes the boundary type, gets classified, and is redacted — so no command
//! can bypass either step by construction.
//!
//! `CommandError` carries several optional context fields and trips clippy's
//! 128-byte `result_large_err` threshold. It crosses IPC exactly once per
//! command and is never returned in a hot loop, so the boxing the lint asks
//! for would only add an allocation on the failure path.
#![expect(
    clippy::result_large_err,
    reason = "CommandError is the IPC error contract; boxing it would change every command signature"
)]

#[cfg(feature = "desktop")]
pub mod auth;
pub mod branches;
#[cfg(feature = "desktop")]
pub mod cli_launcher;
pub mod commits;
pub mod conflicts;
#[cfg(feature = "desktop")]
pub mod diagnostics;
#[cfg(feature = "desktop")]
pub mod external_editors;
pub mod files;
#[cfg(feature = "desktop")]
pub mod github;
pub mod identity;
pub mod pulls;
pub mod recovery;
#[cfg(feature = "desktop")]
pub mod remote;
pub mod remotes;
pub mod repo;
pub mod staging;
pub mod status;
pub mod tags;
#[cfg(feature = "desktop")]
pub mod terminal;
#[cfg(feature = "desktop")]
pub mod updater;
pub mod worktrees;

pub use crate::git::types::CommandError;

/// Run a command's work (a `git`/`gh` subprocess or a libgit2 read) off the
/// webview's main thread. Synchronous Tauri commands execute on the main
/// thread, so anything slow there freezes the whole UI (no repaint) until it
/// returns — a status walk over a large working tree just as much as a
/// subprocess; wrapping the work in `spawn_blocking` keeps the UI responsive.
/// Every command goes through here unless it is instant by design (the closed
/// `SYNC_BY_DESIGN` set in `registration_tests`), and the non-`Send`
/// `git2::Repository` is opened and dropped inside the closure.
///
/// The closure may fail with anything that converts into [`CommandError`]
/// (`String` diagnostics are classified, `git2::Error`s are typed, the forge
/// and OAuth enums map by variant). The result is redacted before it returns.
pub async fn blocking<T, E, F>(f: F) -> Result<T, CommandError>
where
    F: FnOnce() -> Result<T, E> + Send + 'static,
    E: Into<CommandError> + Send + 'static,
    T: Send + 'static,
{
    #[cfg(feature = "desktop")]
    let joined = tauri::async_runtime::spawn_blocking(f).await;
    // The agent build has no Tauri runtime; it drives commands on tokio directly.
    #[cfg(not(feature = "desktop"))]
    let joined = tokio::task::spawn_blocking(f).await;
    match joined {
        Ok(result) => boundary(result),
        Err(join) => Err(CommandError::internal(format!("git task failed: {join:?}"))),
    }
}

/// The synchronous twin of [`blocking`] for the few commands that are instant
/// by design (lock-and-kill cancels, PTY writes, settings-file ops) — the
/// closed `SYNC_BY_DESIGN` set in `registration_tests`, which fails for any
/// other sync command: same conversion and redaction, no thread hop.
pub fn sync<T, E, F>(f: F) -> Result<T, CommandError>
where
    F: FnOnce() -> Result<T, E>,
    E: Into<CommandError>,
{
    boundary(f())
}

/// Convert + redact an already-computed result. The one adapter for commands
/// whose work is genuinely `async` (the updater's HTTP check) and so cannot sit
/// inside a `blocking` closure; `blocking` and `sync` funnel through it too.
pub fn boundary<T, E>(result: Result<T, E>) -> Result<T, CommandError>
where
    E: Into<CommandError>,
{
    result.map_err(|e| e.into().redacted())
}
/// Guard the declaration/registration/invocation parity that the compiler
/// cannot: a `#[tauri::command]` fn missing from `lib.rs`'s
/// `generate_handler!` list compiles fine and only fails at runtime with
/// "command not found" (the #1 IPC footgun), and a frontend `invoke("…")`
/// naming an unregistered command fails the same way. Its submodules audit
/// the other two contract rules the compiler cannot see: thread placement
/// (`SYNC_BY_DESIGN`) and secret-bearing parameters (`SECRET_BEARING_COMMANDS`).
#[cfg(test)]
mod registration_tests;

#[cfg(test)]
mod tests {
    use super::blocking;

    /// `blocking` runs on Tauri's runtime in the app and on tokio in the agent
    /// build; both must convert and redact the same way.
    #[test]
    fn blocking_converts_and_redacts_on_either_runtime() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();

        let ok = rt.block_on(blocking(|| Ok::<_, String>(7)));
        assert_eq!(ok.unwrap(), 7);

        let token = format!("ghp_{}", "a".repeat(36));
        let leaked =
            format!("fatal: Authentication failed for 'https://{token}@github.com/o/r.git'");
        let err = rt
            .block_on(blocking(move || Err::<(), _>(leaked)))
            .unwrap_err();
        assert!(!format!("{err:?}").contains(&token), "{err:?}");
    }
}
