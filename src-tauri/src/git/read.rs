//! Read-only repository access via libgit2 (`git2`).
//!
//! All functions take a filesystem path and open the repo fresh. `git2`
//! `Repository` handles are not `Send`, so we never hold one across the async
//! Tauri command boundary — open, read, drop. This facade keeps the IPC-facing
//! `git::read::*` surface stable while focused siblings own repo summaries,
//! branches, and repo-local identity.

mod branches;
mod config_env;
mod identity;
mod merge_history;
mod paths;
mod range;
mod recents;
mod remotes;
mod repo;
mod search;
#[cfg(test)]
mod tests;

pub use branches::{branches, can_fast_forward};
pub use identity::{default_identity, repo_identity};
pub use merge_history::{DEFAULT_MERGE_HISTORY_LIMIT, MAX_MERGE_HISTORY_LIMIT, list_merge_history};
pub use paths::suggest_tree_paths;
pub use range::{ancestor_refs, default_base_branch, range_commits};
pub use recents::recents_status;
pub use remotes::list_remotes;
pub use repo::{commit_graph, open, open_path, parse_oid, probe_dropped_paths, summary_classified};
pub use search::search_history;
