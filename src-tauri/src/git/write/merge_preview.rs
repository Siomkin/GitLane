//! Merge dry run: which files a merge would leave conflicted, without starting
//! it. Read-shaped, but it lives in the write layer because it runs the real
//! `git` — only that honours the user's merge drivers and rename detection the
//! way the merge itself will.
//!
//! `merge-tree --write-tree` leaves the worktree, index and refs alone. It does
//! write the merged tree's objects, unreferenced, for `git gc` to collect.

use std::collections::VecDeque;
use std::path::Path;
use std::sync::{LazyLock, Mutex, PoisonError};

use git2::Repository;

use super::cli::run_git_stdout_raw_allow_exit_codes;
use super::operands::ensure_operand;
use crate::git::read::{open, parse_oid};
use crate::git::types::{MergeConflictPreview, MergePreviewFile};

/// Conflicted paths listed per preview; the rest is reported as `truncated`.
pub(super) const MAX_PREVIEW_FILES: usize = 200;
const CACHE_ENTRIES: usize = 16;

/// Gitdir, ours, theirs.
type CacheKey = (String, String, String);

static CACHE: LazyLock<Mutex<VecDeque<(CacheKey, MergeConflictPreview)>>> =
    LazyLock::new(Default::default);

/// Preview merging `theirs` into `ours`. Unresolvable revisions are errors; a
/// dry run git cannot perform (Git before 2.38, unrelated histories) is an
/// unavailable preview, because the merge action stays usable without one.
pub fn preview_merge_conflicts(
    path: &str,
    ours: &str,
    theirs: &str,
) -> Result<MergeConflictPreview, String> {
    ensure_operand(ours)?;
    ensure_operand(theirs)?;
    let repo = open(path).map_err(|e| e.to_string())?;
    let ours = commit_oid(&repo, ours)?;
    let theirs = commit_oid(&repo, theirs)?;
    let key = (
        repo.path().to_string_lossy().into_owned(),
        ours.to_string(),
        theirs.to_string(),
    );
    if let Some(hit) = cached(&key) {
        return Ok(hit);
    }

    let (behind_count, _) = repo
        .graph_ahead_behind(theirs, ours)
        .map_err(|e| e.to_string())?;
    let mut preview = MergeConflictPreview {
        available: false,
        ours_oid: key.1.clone(),
        theirs_oid: key.2.clone(),
        behind_count,
        conflicts: Vec::new(),
        truncated: false,
    };
    // Exit 1 is "merged with conflicts"; anything else non-zero means no answer.
    let args = [
        "merge-tree",
        "--write-tree",
        "--name-only",
        "--no-messages",
        "-z",
        key.1.as_str(),
        key.2.as_str(),
    ];
    let Ok(stdout) = run_git_stdout_raw_allow_exit_codes(path, &args, &[1]) else {
        return Ok(preview);
    };
    // `<tree oid>\0`, then one `<path>\0` per conflicted file.
    let mut fields = stdout.split(|byte| *byte == 0).filter(|f| !f.is_empty());
    let Some(tree) = fields
        .next()
        .and_then(|oid| std::str::from_utf8(oid).ok())
        .and_then(|oid| parse_oid(&repo, oid).ok())
        .and_then(|oid| repo.find_tree(oid).ok())
    else {
        return Ok(preview);
    };
    preview.available = true;
    preview.conflicts = fields
        .by_ref()
        .take(MAX_PREVIEW_FILES)
        .map(|raw| {
            // shortcut: a non-UTF-8 path misses the lookup and lists 0 regions,
            // look it up by raw bytes if such names need a real count.
            let path = String::from_utf8_lossy(raw).into_owned();
            let regions = tree
                .get_path(Path::new(&path))
                .and_then(|entry| repo.find_blob(entry.id()))
                .map_or(0, |blob| conflict_regions(blob.content(), &key.1));
            MergePreviewFile { path, regions }
        })
        .collect();
    preview.truncated = fields.next().is_some();

    remember(key, preview.clone());
    Ok(preview)
}

fn commit_oid(repo: &Repository, rev: &str) -> Result<git2::Oid, String> {
    repo.revparse_single(rev)
        .and_then(|object| object.peel_to_commit())
        .map(|commit| commit.id())
        .map_err(|e| e.to_string())
}

/// Opening markers this dry run wrote. Git labels them with the `ours` operand,
/// so markers already committed in the file don't count, and the marker length
/// is left open because `conflict-marker-size` can change it.
fn conflict_regions(content: &[u8], ours: &str) -> usize {
    content
        .split(|byte| *byte == b'\n')
        .filter(|line| {
            let markers = line.iter().take_while(|byte| **byte == b'<').count();
            markers > 0
                && line[markers..]
                    .strip_prefix(b" ")
                    .is_some_and(|label| label.starts_with(ours.as_bytes()))
        })
        .count()
}

pub(super) fn cached(key: &CacheKey) -> Option<MergeConflictPreview> {
    let mut cache = CACHE.lock().unwrap_or_else(PoisonError::into_inner);
    let hit = cache.iter().position(|(entry, _)| entry == key)?;
    // Most recently used goes last, so eviction takes the front.
    let entry = cache.remove(hit)?;
    let preview = entry.1.clone();
    cache.push_back(entry);
    Some(preview)
}

fn remember(key: CacheKey, preview: MergeConflictPreview) {
    let mut cache = CACHE.lock().unwrap_or_else(PoisonError::into_inner);
    if cache.len() >= CACHE_ENTRIES {
        cache.pop_front();
    }
    cache.push_back((key, preview));
}
