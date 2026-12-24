//! What one libgit2 status entry means in each bucket of the working status.

use std::path::Path;

use git2::{DiffDelta, Status};

use crate::git::types::ChangeStatus;
use crate::git::worktree_fs::open_regular_worktree_file;

/// The staged (index vs HEAD) status of an entry, if it has one.
///
/// Rename is tested first because it is the only status naming *two* paths, and
/// libgit2 combines it with the flag for whatever else the move did (a rename
/// plus an edit is RENAMED | MODIFIED). Reporting such a pair as a plain
/// modification drops `previous_path`, and with it the old path's side of the
/// change (GL-127).
pub(super) fn staged_status(s: Status, intent_to_add: bool) -> Option<ChangeStatus> {
    if s.contains(Status::INDEX_RENAMED) {
        Some(ChangeStatus::Renamed)
    } else if s.contains(Status::INDEX_NEW) {
        // Intent-to-add records the path but stages no content — git
        // counts it as unstaged, so it belongs in the other bucket.
        (!intent_to_add).then_some(ChangeStatus::Added)
    } else if s.contains(Status::INDEX_MODIFIED) {
        Some(ChangeStatus::Modified)
    } else if s.contains(Status::INDEX_DELETED) {
        Some(ChangeStatus::Deleted)
    } else if s.contains(Status::INDEX_TYPECHANGE) {
        Some(ChangeStatus::Typechange)
    } else {
        None
    }
}

/// The unstaged (worktree vs index) status of an entry, if it has one.
///
/// Rename first, for the reason given on [`staged_status`]: a move that also
/// edited the file is WT_RENAMED | WT_MODIFIED, and calling that "modified"
/// would hide the old path — leaving its deletion behind after staging, and
/// disagreeing with the rename diff the review pane renders.
pub(super) fn unstaged_status(s: Status, intent_to_add: bool) -> Option<ChangeStatus> {
    let status = if s.contains(Status::WT_RENAMED) {
        Some(ChangeStatus::Renamed)
    } else if s.contains(Status::WT_NEW) {
        Some(ChangeStatus::Untracked)
    } else if s.contains(Status::WT_MODIFIED) {
        Some(ChangeStatus::Modified)
    } else if s.contains(Status::WT_DELETED) {
        Some(ChangeStatus::Deleted)
    } else if s.contains(Status::WT_TYPECHANGE) {
        Some(ChangeStatus::Typechange)
    } else {
        None
    };
    // An intent-to-add path surfaces here as an unstaged addition (git's
    // ` A`) — libgit2 marks it WT_MODIFIED vs the recorded entry, or sets
    // no WT flag at all when the file is empty. A worktree deletion still
    // wins: the file is gone, not pending.
    if intent_to_add && status != Some(ChangeStatus::Deleted) {
        Some(ChangeStatus::Added)
    } else {
        status
    }
}

/// The path a change is listed under, and a rename's old path.
pub(super) fn delta_paths(
    delta: Option<&DiffDelta<'_>>,
    status: ChangeStatus,
    entry_path: &str,
) -> (String, Option<String>) {
    let text = |path: &Path| path.to_string_lossy().to_string();
    let old = delta.and_then(|d| d.old_file().path().map(text));
    let path = delta
        .and_then(|d| d.new_file().path().map(text))
        .or_else(|| old.clone())
        .unwrap_or_else(|| entry_path.to_string());
    (path, old.filter(|_| status == ChangeStatus::Renamed))
}

pub(super) enum UntrackedContent {
    Binary,
    Text { lines: usize, truncated: bool },
}

/// Classify and count a file libgit2 has not examined. Bounded so a huge
/// untracked file can't hold up the status read or balloon memory just to
/// estimate a line count; files past the cap are counted approximately.
pub(super) fn probe_untracked(workdir: &Path, path: &str) -> Option<UntrackedContent> {
    use std::io::Read;
    const MAX_PROBE: u64 = 1 << 20; // 1 MiB

    let mut file = open_regular_worktree_file(workdir, path).ok()?;
    let truncated = file.len() > MAX_PROBE;
    let mut buf = Vec::new();
    file.reader().take(MAX_PROBE).read_to_end(&mut buf).ok()?;
    if buf.contains(&0) {
        return Some(UntrackedContent::Binary);
    }
    Some(UntrackedContent::Text {
        lines: String::from_utf8_lossy(&buf).lines().count(),
        truncated,
    })
}
