//! The desktop side of remote repositories (remote-ssh-repos): `ssh://`
//! locators, one `ssh` session per host running the agent, and the classified
//! errors a failed session turns into.
//!
//! Results here are command results on their way to IPC, so the same
//! `result_large_err` reasoning as `commands/` applies.
#![expect(
    clippy::result_large_err,
    reason = "CommandError is the IPC error contract; boxing it would change every command signature"
)]

pub mod announced;
pub mod askpass;
pub mod bootstrap;
pub mod connect;
pub mod connections;
#[cfg(test)]
mod e2e_tests;
pub mod forward;
pub mod install;
pub mod locator;
pub mod registry;
pub mod server_auth;
pub mod session;
pub mod ssh_config;
pub mod ssh_errors;
#[cfg(test)]
mod test_support;

/// The current user's home folder (`HOME`, else `USERPROFILE` on Windows).
pub fn home_dir() -> Option<std::path::PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|h| !h.is_empty())
        .map(std::path::PathBuf::from)
}
