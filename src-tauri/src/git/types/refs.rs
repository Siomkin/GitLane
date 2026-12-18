//! Refs the navigator lists: local and remote branches with their sync state,
//! stash entries, and reflog entries; plus the outcome of deleting a branch.

use std::collections::BTreeMap;

use serde::Serialize;

/// Result of deleting a local branch. `warning` is set when the ref was deleted
/// but a cleanup step after it failed, so the frontend can report it on its own
/// instead of parsing it out of `message`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchDeleteOutcome {
    /// What was deleted, e.g. `Deleted feature`.
    pub message: String,
    /// A complete sentence describing what was left behind, if anything.
    pub warning: Option<String>,
}

/// A stash entry for the sidebar's STASHES group.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StashEntry {
    /// Stash index `N` in `stash@{N}` (0 = most recent).
    pub index: usize,
    /// The stash subject line.
    pub message: String,
    /// The stash commit oid (diffable like a commit vs its first parent).
    pub oid: String,
    /// Committer timestamp of the stash commit itself, used to slot the stash
    /// into the date-ordered history at the point it was created (stashes sit at
    /// their own time, not next to their base commit).
    pub timestamp: i64,
    /// First parent of the stash commit: the commit the stash was created from.
    pub base_oid: Option<String>,
    /// Committer timestamp of `base_oid`, used to place dangling-base stashes near
    /// their chronological position when the exact base is outside the graph.
    pub base_timestamp: Option<i64>,
    /// Bounded first-parent chain from `base_oid`, used only when the exact base
    /// is outside the visible branch graph but rejoins it shortly after.
    pub context: Vec<StashContextCommit>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StashContextCommit {
    pub id: String,
    pub short_id: String,
    pub summary: String,
    pub author_name: String,
    pub author_email: String,
    pub timestamp: i64,
    pub parents: Vec<String>,
}

/// Whether a [`BranchInfo`] is a local branch or a remote-tracking one. The
/// kind-conditional `Option` fields on `BranchInfo` (`remote` vs
/// `upstream`/`push_remote`/`sync`) are documented per field; making the kind
/// itself an enum at least typo-proofs the producers and consumers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BranchKind {
    Local,
    Remote,
}

/// A branch entry for the sidebar.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchInfo {
    pub name: String,
    pub kind: BranchKind,
    pub target: Option<String>,
    /// Committer time (epoch seconds) of the branch's tip commit. Git records
    /// no branch *creation* time, so this is the proxy for "last updated" that
    /// the navigator orders branches by. `None` when the tip can't be peeled.
    pub tip_time: Option<i64>,
    pub is_head: bool,
    /// Upstream branch name, if any (local branches only).
    pub upstream: Option<String>,
    /// For a remote branch (`kind == "remote"`), the configured remote it
    /// belongs to — resolved by matching the ref against the known remote list,
    /// so a slash-containing remote name is handled correctly. `None` for local
    /// branches. Lets the frontend address the remote/branch split without
    /// re-guessing it from the first `/`.
    pub remote: Option<String>,
    /// For a local branch, its fetch/upstream remote
    /// (`branch.<name>.remote`) when set. Git's `"."` value denotes another
    /// branch in the same repository. `None` for remote branches.
    pub upstream_remote: Option<String>,
    /// For a local branch, the actual push remote after Git's precedence:
    /// `branch.<name>.pushRemote` → `remote.pushDefault` →
    /// `branch.<name>.remote` → `origin`. `None` for remote branches.
    pub push_remote: Option<String>,
    /// Ahead/behind state against the configured upstream. Remote branches do
    /// not have their own upstream state, so this is `None` for them.
    pub sync: Option<BranchSyncState>,
}

/// Local branch sync state against its configured upstream.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BranchSyncStatus {
    /// The repo has no remotes at all.
    NoRemote,
    /// Remotes exist but the branch tracks nothing.
    NoUpstream,
    /// The configured upstream no longer resolves to a remote-tracking ref.
    StaleUpstream,
    /// Ahead/behind could not be computed.
    Unknown,
    UpToDate,
    Ahead,
    Behind,
    Diverged,
}

/// Local branch sync state resolved by libgit2.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchSyncState {
    pub status: BranchSyncStatus,
    /// Configured upstream display name (e.g. `origin/main`), including stale
    /// upstreams that no longer resolve to a remote-tracking ref.
    pub upstream: Option<String>,
    pub ahead: usize,
    pub behind: usize,
}

/// One recent reflog entry from HEAD or a local ref. Recovery operations use
/// `oid`, while the selectors make the original reflog source visible.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflogEntry {
    pub oid: String,
    pub short_oid: String,
    pub selector: String,
    pub short_selector: String,
    pub ref_name: String,
    pub subject: String,
    pub committer_name: String,
    pub committer_email: String,
    pub timestamp: i64,
}

/// The newest reflog entries, bounded by the caller's limit.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflogList {
    pub entries: Vec<ReflogEntry>,
    /// True when the limit cut the walk short (more entries exist).
    pub truncated: bool,
}

/// The newest stashes, bounded by the stash-list cap.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StashList {
    pub entries: Vec<StashEntry>,
    /// True when the cap cut the list short (more stashes exist).
    pub truncated: bool,
}

/// One tag ref advertised by a remote (`git ls-remote --tags`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteTagEntry {
    /// Target object OID (commit OID for lightweight tags, tag object OID for annotated tags).
    pub oid: String,
    /// Peeled commit OID from the `^{}` line for annotated tags, if advertised.
    pub peeled_oid: Option<String>,
}

/// Bounded snapshot of tags advertised by a remote's fetch endpoint.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteTagList {
    pub remote: String,
    pub tags: BTreeMap<String, RemoteTagEntry>,
    /// True when the remote advertised more unique tags than the response cap.
    pub truncated: bool,
    /// True only when the remote has a single effective push endpoint that equals
    /// its effective fetch endpoint (so optimistic push/delete updates are sound).
    pub push_matches_fetch: bool,
}
