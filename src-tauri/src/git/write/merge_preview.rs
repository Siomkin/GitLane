//! Merge dry run: which files a merge would leave conflicted, without starting
//! it. Read-shaped, but it lives in the write layer because it runs the real
//! `git` — only that honours merge attributes and rename detection the way the
//! merge itself will.
//!
//! `merge-tree --write-tree` leaves the worktree, index and refs alone. It does
//! write the merged tree's objects, unreferenced, for `git gc` to collect.

use std::collections::VecDeque;
use std::path::Path;
use std::process::Stdio;
use std::sync::{LazyLock, Mutex, PoisonError};

use git2::Repository;

use super::cli::{git_command, launch_error, run_git_stdout_raw_allow_exit_codes};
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
/// dry run git cannot perform (Git before 2.38, unrelated histories, objects a
/// partial clone has not fetched) or whose answer would not match the merge
/// (see [`config_decides_merge`]) is an unavailable preview, because the merge
/// action stays usable without one.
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
    let (behind_count, _) = repo
        .graph_ahead_behind(theirs, ours)
        .map_err(|e| e.to_string())?;
    let mut preview = MergeConflictPreview {
        available: false,
        ours_oid: ours.to_string(),
        theirs_oid: theirs.to_string(),
        behind_count,
        conflicts: Vec::new(),
        truncated: false,
    };
    // Before the cache: config can change while the tips stay the same.
    if config_decides_merge(path, &repo, ours) {
        return Ok(preview);
    }
    let key = (
        repo.path().to_string_lossy().into_owned(),
        ours.to_string(),
        theirs.to_string(),
    );
    if let Some(hit) = cached(&key) {
        return Ok(hit);
    }

    // The merge runs with `ours` checked out, so its `.gitattributes` apply, not
    // the current worktree's. Git before 2.41 has no `--attr-source` and can only
    // answer while `ours` is what is checked out.
    let checked_out = || repo.head().ok().and_then(|head| head.target()) == Some(ours);
    let Some(stdout) = merge_tree(path, true, &key.1, &key.2).or_else(|| {
        checked_out()
            .then(|| merge_tree(path, false, &key.1, &key.2))
            .flatten()
    }) else {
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

/// Run the dry run; `None` when git gave no answer. Exit 1 is "merged with
/// conflicts".
fn merge_tree(path: &str, attr_source: bool, ours: &str, theirs: &str) -> Option<Vec<u8>> {
    let mut command = git_command(path).ok()?;
    if attr_source {
        command.arg(format!("--attr-source={ours}"));
    }
    let output = command
        .args([
            "merge-tree",
            "--write-tree",
            "--name-only",
            "--no-messages",
            "-z",
            ours,
            theirs,
        ])
        // A partial clone would download missing blobs just to draw a badge.
        // With every transport refused, git fails instead.
        .env("GIT_ALLOW_PROTOCOL", "none")
        .stdin(Stdio::null())
        .output()
        .map_err(launch_error)
        .ok()?;
    matches!(output.status.code(), Some(0 | 1)).then_some(output.stdout)
}

/// Whether config makes the dry run unsafe or wrong. A custom merge driver is an
/// arbitrary command that may write to the worktree, so a preview must not run
/// one. `merge-tree` also ignores `branch.<name>.mergeOptions`, so a strategy set
/// there for a branch at `ours` would make the real merge end differently.
fn config_decides_merge(path: &str, repo: &Repository, ours: git2::Oid) -> bool {
    let args = [
        "config",
        "-z",
        "--get-regexp",
        r"^(merge\..*\.driver|branch\..*\.mergeoptions)$",
    ];
    // Exit 1 is "no such key". Unreadable config is no basis for a preview.
    let Ok(stdout) = run_git_stdout_raw_allow_exit_codes(path, &args, &[1]) else {
        return true;
    };
    String::from_utf8_lossy(&stdout)
        .split_terminator('\0')
        .any(|entry| {
            let (key, value) = entry.split_once('\n').unwrap_or((entry, ""));
            let Some(branch) = key
                .strip_prefix("branch.")
                .and_then(|key| key.strip_suffix(".mergeoptions"))
            else {
                return true;
            };
            let sets_strategy = value.split_whitespace().any(|option| {
                ["-X", "-s", "--strategy"]
                    .iter()
                    .any(|flag| option.starts_with(flag))
            });
            sets_strategy
                && repo
                    .find_reference(&format!("refs/heads/{branch}"))
                    .is_ok_and(|reference| reference.target() == Some(ours))
        })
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
