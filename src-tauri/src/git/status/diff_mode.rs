//! Diff sizing, layout, and index-side mode enums shared by `git::status::*`.

use std::io::Read;

use git2::Repository;

use crate::git::read::parse_oid;

use crate::git::types::{ChangeStatus, FileDiff};
use crate::git::worktree_fs::open_regular_worktree_file;

/// Context for a whole-file diff: more than any file under `DIFF_LINE_LIMIT`
/// has lines, yet far from libgit2's integer limits.
pub(super) const WHOLE_FILE_CONTEXT: u32 = 1 << 24;

/// Byte cap for counting total lines on the new side (matches the frontend's
/// 2 MiB inline context-expansion cap so oversized files stay cheap).
const MAX_LINE_COUNT_BYTES: u64 = 2 * 1024 * 1024;

/// How a single-file diff is laid out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiffLayout {
    /// Changed lines with 3 lines of context, split into hunks.
    Hunks,
    /// Every line of the file as one hunk.
    WholeFile,
}

impl DiffLayout {
    /// The layout a request's optional `whole_file` flag names; absent means hunks.
    pub fn from_whole_file(whole_file: Option<bool>) -> Self {
        if whole_file.unwrap_or(false) {
            Self::WholeFile
        } else {
            Self::Hunks
        }
    }
}

/// Per-file cap on rendered diff lines. A single pathological file (a minified
/// bundle, a generated lockfile, a vendored blob) can hold hundreds of thousands
/// of lines; serializing and shipping them all blocks the webview even with
/// frontend virtualization. Beyond this the diff is truncated and the UI offers
/// an explicit "show full diff" that re-requests it uncapped.
pub const DIFF_LINE_LIMIT: usize = 20_000;

/// Whether a one-file diff stops at [`DIFF_LINE_LIMIT`] or renders every line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiffLimit {
    /// Truncate at [`DIFF_LINE_LIMIT`] rendered lines.
    Capped,
    /// No cap: the explicit "show full diff" request.
    Full,
}

impl DiffLimit {
    /// The limit a request's optional `full` flag names; absent means capped.
    pub fn from_full(full: Option<bool>) -> Self {
        if full.unwrap_or(false) {
            Self::Full
        } else {
            Self::Capped
        }
    }

    /// The rendered-line cap this limit stands for.
    pub fn line_limit(self) -> usize {
        match self {
            Self::Capped => DIFF_LINE_LIMIT,
            Self::Full => usize::MAX,
        }
    }
}

/// Which comparison a working-tree diff shows, and so which side a hunk or
/// line staging request takes its patch from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexSide {
    /// The staged diff: `HEAD` vs the index (`git diff --cached`).
    Staged,
    /// The unstaged diff: the index vs the working tree (`git diff`).
    Unstaged,
}

impl IndexSide {
    /// The side a request's `staged` flag names.
    pub fn from_staged(staged: bool) -> Self {
        if staged { Self::Staged } else { Self::Unstaged }
    }
}

/// Run `render` with [`WHOLE_FILE_CONTEXT`] capped at [`DIFF_LINE_LIMIT`] when
/// `layout == DiffLayout::WholeFile`, falling back to 3-line hunks (with the
/// caller's `limit`) when the whole-file diff exceeds the 20,000-line cap
/// (`whole.truncated`). Sets [`FileDiff::whole_file`] accordingly.
pub(super) fn render_with_layout(
    layout: DiffLayout,
    limit: DiffLimit,
    mut render: impl FnMut(u32, usize) -> Result<FileDiff, git2::Error>,
) -> Result<FileDiff, git2::Error> {
    if layout == DiffLayout::WholeFile {
        let mut whole = render(WHOLE_FILE_CONTEXT, DIFF_LINE_LIMIT)?;
        if !whole.truncated {
            whole.whole_file = !whole.binary;
            return Ok(whole);
        }
    }
    let mut hunks = render(3, limit.line_limit())?;
    hunks.whole_file = false;
    Ok(hunks)
}

/// Count newline-delimited lines in a UTF-8/text byte buffer.
pub(super) fn count_text_lines(bytes: &[u8]) -> Option<u32> {
    if bytes.is_empty() {
        return Some(0);
    }
    let newlines = bytes.iter().filter(|&&b| b == b'\n').count();
    let total = if bytes.ends_with(b"\n") {
        newlines
    } else {
        newlines + 1
    };
    u32::try_from(total).ok()
}

/// Populate `file.new_line_count` for a non-binary, non-truncated, non-deleted
/// text diff so the frontend can offer trailing context expansion on first paint.
pub(super) fn populate_new_line_count(repo: &Repository, file: &mut FileDiff, read_workdir: bool) {
    if file.new_line_count.is_some()
        || file.binary
        || file.truncated
        || file.status == ChangeStatus::Deleted
        || file.status == ChangeStatus::Untracked
        || file.hunks.is_empty()
    {
        return;
    }
    if read_workdir {
        if let Some(wd) = repo.workdir()
            && let Ok(mut opened) = open_regular_worktree_file(wd, &file.path)
            && opened.len() <= MAX_LINE_COUNT_BYTES
        {
            let mut buf = Vec::new();
            if opened
                .reader()
                .take(MAX_LINE_COUNT_BYTES + 1)
                .read_to_end(&mut buf)
                .is_ok()
                && u64::try_from(buf.len()).is_ok_and(|n| n <= MAX_LINE_COUNT_BYTES)
            {
                file.new_line_count = count_text_lines(&buf);
            }
        }
        return;
    }
    if let Some(oid_str) = file.new_oid.as_deref()
        && let Ok(oid) = parse_oid(repo, oid_str)
        && let Ok(blob) = repo.find_blob(oid)
        && u64::try_from(blob.size()).is_ok_and(|s| s <= MAX_LINE_COUNT_BYTES)
    {
        file.new_line_count = count_text_lines(blob.content());
    }
}
