//! Serializable types shared across the Rust <-> frontend (IPC) boundary.
//!
//! Everything here is the data the React layer consumes; keep field names in
//! sync with the zod schemas in `src/lib/api/schemas/`, which mirror these structs.
//!
//! The declarations live in focused modules under `types/`, one per domain, and
//! are re-exported flat from here (GL-341) — so every caller keeps writing
//! `crate::git::types::Foo` regardless of which module owns `Foo`.

mod auth;
mod conflicts;
mod diff;
mod differences;
mod error;
mod files;
mod forge;
mod graph;
mod merge_history;
mod preview;
mod refs;
mod remote;
mod repo;
mod requests;
mod status;
mod worktree;

pub use auth::*;
pub use conflicts::*;
pub use diff::*;
pub use differences::*;
pub use error::*;
pub use files::*;
pub use forge::*;
pub use graph::*;
pub use merge_history::*;
pub use preview::*;
pub use refs::*;
pub use remote::*;
pub use repo::*;
pub use requests::*;
pub use status::*;
pub use worktree::*;
