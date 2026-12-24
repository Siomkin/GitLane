//! User-configurable terminal agents — the source of truth for the launchable
//! AI-CLI entries shown in the Terminal toolbar.
//!
//! Agents live in a JSON file under the app data dir (`terminal-agents.json`)
//! so the user can add, edit, reorder, hide, or remove them from Settings
//! without rebuilding. On load each agent's `available` flag is probed fresh
//! against PATH (missing binaries grey out in the toolbar). The file holds the
//! *editable* fields only ([`AgentEntry`]); `available` is computed, never
//! persisted — it would go stale the moment PATH changes.

mod agents;
mod defaults;
mod messages;
mod migrations;
mod probe;

pub use agents::{TerminalAgent, load, reset_to_defaults, save};
pub use messages::{CommitAgentMessages, load_messages, reset_messages_to_defaults, save_messages};
pub use probe::probe_available;

#[cfg(test)]
mod tests;
