//! Remote, fetch, push, and authentication-aware git writes.
//!
//! Facade over the focused submodules: `transport` (running a network command
//! under a credential), `config` (remote add/remove/url/username), `pull`,
//! `push`, `fetch`, `force_push`, and `check` (does a remote accept the
//! saved credential).

mod check;
mod config;
mod fetch;
mod force_push;
mod pull;
mod push;
mod remote_tags;
mod transport;

pub use check::check_remote_access;
pub use config::{
    add_remote, remove_remote, set_remote_forge_config, set_remote_url, set_remote_username,
};
pub use fetch::fetch;
pub use force_push::{force_push, validate_force_push_route};
pub use pull::{branch_pull_target, pull_branch};
pub use push::{
    branch_push_remote, delete_remote_branch, delete_remote_tag, publish_branch, publish_remote,
    push_branch, push_tag,
};
pub use remote_tags::list_remote_tags;

pub(crate) use config::effective_push_endpoints;
pub(super) use config::push_endpoint_token;
pub(super) use push::{push_destination, split_configured_remote};

// Reached only by the write-path tests, which assert on the exact git output
// each of these classifies.
#[cfg(test)]
pub(super) use fetch::{is_concurrent_fetch_ref_update, is_tag_clobber_rejection};
#[cfg(test)]
pub(super) use push::{is_missing_remote_ref, push_target_at};
#[cfg(all(test, unix))]
pub(super) use remote_tags::list_remote_tags_with_timeout;
// Its only caller is the unix-only hook-boundary test.
#[cfg(all(test, unix))]
pub(crate) use transport::run_push_under;
