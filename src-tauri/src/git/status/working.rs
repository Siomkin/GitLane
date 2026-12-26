//! Working-tree status and per-file working diff reads.

use std::collections::{HashMap, HashSet};

use git2::{DiffOptions, Repository, Status};

use crate::git::read::open;
use crate::git::types::{
    ChangeStatus, DiffWhitespace, FileChange, FileDiff, HeadCounts, WorkingChanges,
};

mod entry;
mod new_path;

use super::advanced::{advanced_state, annotate_advanced_files};
use super::diff::{
    DiffLayout, DiffLimit, IndexSide, diffs_to_changes, diffs_to_files, literal_file_options,
    populate_new_line_count, render_with_layout,
};
use entry::{UntrackedContent, delta_paths, probe_untracked, staged_status, unstaged_status};
pub(super) use new_path::renamed_diff;
use new_path::{comparison, find_options, untracked_file_diff};

/// Resolve the HEAD commit's tree, if any (a fresh repo with no commits has
/// none).
pub(super) fn head_tree(repo: &Repository) -> Option<git2::Tree<'_>> {
    repo.head()
        .ok()
        .and_then(|h| h.peel_to_commit().ok())
        .and_then(|c| c.tree().ok())
}

/// True when the index entry for `path` is an intent-to-add record
/// (`git add -N`). libgit2 reports such paths as `INDEX_NEW | WT_MODIFIED`,
/// but git itself treats them as *unstaged* (` A` in porcelain, empty
/// `git diff --cached`, `git commit` refuses), so they must not land in the
/// staged bucket.
pub(super) fn is_intent_to_add(index: Option<&git2::Index>, path: &str) -> bool {
    index
        .and_then(|ix| ix.get_path(std::path::Path::new(path), 0))
        .is_some_and(|e| {
            git2::IndexEntryExtendedFlag::from_bits_truncate(e.flags_extended)
                .contains(git2::IndexEntryExtendedFlag::INTENT_TO_ADD)
                // Some git versions record the entry with a null blob oid
                // instead of (or in addition to) the extended flag.
                || e.id.is_zero()
        })
}

/// Added lines, deleted lines and whether it is binary, by path.
type LineCounts = HashMap<String, (usize, usize, bool)>;

fn line_counts(diff: &git2::Diff<'_>) -> Result<LineCounts, git2::Error> {
    Ok(diffs_to_changes(diff)?
        .into_iter()
        .map(|fc| (fc.path, (fc.add, fc.del, fc.binary)))
        .collect())
}

fn staged_line_counts(
    repo: &Repository,
    head: Option<&git2::Tree<'_>>,
) -> Result<LineCounts, git2::Error> {
    let mut diff = repo.diff_tree_to_index(head, None, Some(&mut DiffOptions::new()))?;
    // Match the status pass's head→index rename detection so a renamed file's
    // line counts are grouped under one path instead of split add/del.
    diff.find_similar(None)?;
    line_counts(&diff)
}

fn unstaged_line_counts(repo: &Repository) -> Result<LineCounts, git2::Error> {
    let mut o = DiffOptions::new();
    o.update_index(false)
        .include_untracked(true)
        .recurse_untracked_dirs(true);
    let mut diff = repo.diff_index_to_workdir(None, Some(&mut o))?;
    // Mirror the status pass's index→workdir rename detection so a renamed
    // file's line counts group under one path instead of split add/del.
    // libgit2's status (with only renames_index_to_workdir set) runs
    // find_similar with RENAMES | FOR_UNTRACKED — the latter lets the new
    // side, an untracked file, be a rename target. Match exactly: adding
    // more (e.g. renames_from_rewrites) would detect renames the status
    // pass doesn't, so a path could be a rename here but split there and
    // the count lookup would miss.
    let mut find = git2::DiffFindOptions::new();
    find.renames(true).for_untracked(true);
    diff.find_similar(Some(&mut find))?;
    line_counts(&diff)
}

/// Give the unstaged entry of every partly staged file its counts against HEAD,
/// from the same comparison as the Include view's diff. Reads only those files.
fn fill_head_counts(
    repo: &Repository,
    head: Option<&git2::Tree<'_>>,
    staged: &[FileChange],
    unstaged: &mut [FileChange],
) -> Result<(), git2::Error> {
    let staged_paths: HashSet<&str> = staged.iter().map(|f| f.path.as_str()).collect();
    // An untracked file whose old version is staged as deleted shows as a new
    // file in that diff, so its own counts are already the right ones.
    let mut partly: Vec<&mut FileChange> = unstaged
        .iter_mut()
        .filter(|f| f.status != ChangeStatus::Untracked && staged_paths.contains(f.path.as_str()))
        .collect();
    // An empty pathspec would diff the whole tree.
    if partly.is_empty() {
        return Ok(());
    }
    let mut opts = DiffOptions::new();
    opts.update_index(false).disable_pathspec_match(true);
    for file in &partly {
        opts.pathspec(&file.path)?;
    }
    let counts = line_counts(&repo.diff_tree_to_workdir_with_index(head, Some(&mut opts))?)?;
    for file in &mut partly {
        // No delta: the working tree is back to what HEAD has.
        let (add, del, binary) = counts.get(&file.path).copied().unwrap_or((0, 0, false));
        file.head_counts = Some(HeadCounts { add, del, binary });
    }
    Ok(())
}

/// Working-tree status split into staged (index vs HEAD) and unstaged
/// (worktree vs index) buckets. A file can appear in both.
pub fn working_changes(path: &str) -> Result<WorkingChanges, git2::Error> {
    let repo = open(path)?;

    let mut opts = git2::StatusOptions::new();
    opts.update_index(false)
        .include_untracked(true)
        .recurse_untracked_dirs(true)
        .renames_head_to_index(true)
        .renames_index_to_workdir(true);

    let statuses = repo.statuses(Some(&mut opts))?;
    // Used only to detect intent-to-add entries. If the index can't be read
    // (should not happen for an open repo), detection degrades to "off" and an
    // intent-to-add file falls back to its libgit2 classification (staged "A")
    // rather than erroring the whole status read.
    let index = repo.index().ok();

    // Line counts come from two diffs computed once, indexed by path.
    let head = head_tree(&repo);

    let staged_counts = staged_line_counts(&repo, head.as_ref())?;
    let unstaged_counts = unstaged_line_counts(&repo)?;

    let mut staged = Vec::new();
    let mut unstaged = Vec::new();
    let mut conflicted = Vec::new();

    for entry in statuses.iter() {
        let s = entry.status();

        // Unmerged (conflicted) paths are owned by the dedicated conflict
        // workflow (`git::conflicts` + the in-app ConflictWorkspace), not the
        // ordinary stage/unstage view — surfacing them in those buckets would
        // invite normal staging semantics on a file git still considers
        // unresolved. They go in their own bucket instead of being dropped, so
        // they stay visible (and detectable) even when the operation that owns
        // them isn't detected — e.g. `git am`/`bisect`, or a transient
        // `operation_status` failure — rather than vanishing from the UI.
        if s.contains(Status::CONFLICTED) {
            conflicted.push(FileChange {
                path: entry.path().ok().unwrap_or("").to_string(),
                status: ChangeStatus::Conflicted,
                add: 0,
                del: 0,
                binary: false,
                line_count_truncated: false,
                previous_path: None,
                advanced: None,
                head_counts: None,
            });
            continue;
        }

        // Prefer head-to-index path for staged, index-to-workdir for unstaged;
        // fall back to the plain entry path.
        let entry_path = entry.path().ok().unwrap_or("").to_string();

        let intent_to_add =
            s.contains(Status::INDEX_NEW) && is_intent_to_add(index.as_ref(), &entry_path);

        // ---- staged bucket (index vs HEAD) ----
        if let Some(st) = staged_status(s, intent_to_add) {
            // A staged rename carries the old path so unstaging it can restore
            // both sides at once — restoring only the new path would leave the
            // old path's deletion staged (the mirror of the GL-127 stage bug).
            let (p, previous_path) = delta_paths(entry.head_to_index().as_ref(), st, &entry_path);
            let (add, del, binary) = staged_counts.get(&p).copied().unwrap_or((0, 0, false));
            staged.push(FileChange {
                path: p,
                status: st,
                add,
                del,
                binary,
                line_count_truncated: false,
                previous_path,
                advanced: None,
                head_counts: None,
            });
        }

        // ---- unstaged bucket (worktree vs index) ----
        if let Some(st) = unstaged_status(s, intent_to_add) {
            // A pure worktree rename (GL-114) shows as one "R" entry naming the
            // new path; carry the old path so staging it can add both sides at
            // once. Without this the old path's deletion stays unstaged after the
            // add — the GL-127 bug this field fixes.
            let (p, previous_path) =
                delta_paths(entry.index_to_workdir().as_ref(), st, &entry_path);
            let (mut add, del, mut binary) =
                unstaged_counts.get(&p).copied().unwrap_or((0, 0, false));
            let mut line_count_truncated = false;
            // Untracked files don't appear in the index-to-workdir diff stats
            // above unless include_untracked content was diffed; ensure a
            // sensible count by reading the file when needed. The same probe
            // also classifies the file as binary (a NUL byte), since libgit2
            // hasn't examined untracked content to set its own binary flag.
            // Intent-to-add additions get the same treatment — whether their
            // diff carries stats depends on how the entry was recorded.
            if (st == ChangeStatus::Untracked || st == ChangeStatus::Added)
                && add == 0
                && del == 0
                && let Some(wd) = repo.workdir()
            {
                match probe_untracked(wd, &p) {
                    Some(UntrackedContent::Binary) => binary = true,
                    Some(UntrackedContent::Text { lines, truncated }) => {
                        add = lines;
                        line_count_truncated = truncated;
                    }
                    None => {}
                }
            }
            unstaged.push(FileChange {
                path: p,
                status: st,
                add,
                del,
                binary,
                line_count_truncated,
                previous_path,
                advanced: None,
                head_counts: None,
            });
        }
    }

    fill_head_counts(&repo, head.as_ref(), &staged, &mut unstaged)?;

    let changed_paths: Vec<String> = staged
        .iter()
        .chain(unstaged.iter())
        .chain(conflicted.iter())
        .map(|change| change.path.clone())
        .collect();
    let advanced = advanced_state(&repo, &changed_paths);
    annotate_advanced_files(&repo, &mut staged, &advanced);
    annotate_advanced_files(&repo, &mut unstaged, &advanced);

    Ok(WorkingChanges {
        staged,
        unstaged,
        conflicted,
        advanced,
    })
}

/// Diff for a single working-tree file. [`IndexSide::Staged`] → HEAD-tree vs
/// index; [`IndexSide::Unstaged`] → index vs workdir (with untracked content shown).
pub fn file_diff(
    path: &str,
    file: &str,
    side: IndexSide,
    limit: DiffLimit,
    whitespace: DiffWhitespace,
    layout: DiffLayout,
) -> Result<FileDiff, git2::Error> {
    let repo = open(path)?;

    let mut out = render_with_layout(layout, limit, |context_lines, line_limit| {
        let mut opts = literal_file_options(file, whitespace, context_lines)?;

        let diff = if side == IndexSide::Staged {
            let head = head_tree(&repo);
            repo.diff_tree_to_index(head.as_ref(), None, Some(&mut opts))?
        } else {
            opts.update_index(false)
                .include_untracked(true)
                .recurse_untracked_dirs(true)
                .show_untracked_content(true);
            repo.diff_index_to_workdir(None, Some(&mut opts))?
        };

        let mut files = diffs_to_files(&diff, line_limit, whitespace)?;
        // Keep the exact-path selection defensive even though literal pathspec mode
        // should yield at most one delta.
        let result = files
            .iter()
            .position(|f| f.path == file)
            .map(|i| files.swap_remove(i))
            .or_else(|| files.pop());

        // The pathspec above dropped any rename source, so a rename's new path can
        // only come back looking like a whole-file add — on both sides of the index.
        // Re-check exactly those adds for a pairing: the real change is against the
        // old blob, which for a pure move is no change at all. Without this the pane
        // contradicts the +0 −0 the file list shows for the same rename.
        //
        // A failing probe is not a failing file view: it is an extra comparison over
        // paths the request never named (an unreadable directory elsewhere in the
        // worktree can break it), so an error falls through to the plain result below.
        let looks_added = result
            .as_ref()
            .is_none_or(|f| matches!(f.status, ChangeStatus::Added | ChangeStatus::Untracked));
        if looks_added
            && let Ok(Some(renamed)) = renamed_diff(
                file,
                line_limit,
                whitespace,
                context_lines,
                |opts| comparison(&repo, side, opts),
                Some(&mut find_options(side)),
            )
        {
            return Ok(renamed);
        }

        // libgit2's workdir diff doesn't reliably emit content hunks for untracked
        // files, so the list can report additions while this diff comes back empty.
        // When that happens for a brand-new file, synthesize the diff from disk.
        if side == IndexSide::Unstaged
            && result.as_ref().is_none_or(|f| f.hunks.is_empty())
            && repo
                .status_file(std::path::Path::new(file))
                .is_ok_and(|s| s.contains(Status::WT_NEW))
            && let Some(synth) = untracked_file_diff(&repo, file, line_limit)
        {
            return Ok(synth);
        }

        Ok(result.unwrap_or_else(|| FileDiff {
            path: file.to_string(),
            status: ChangeStatus::Modified,
            ..Default::default()
        }))
    })?;
    populate_new_line_count(&repo, &mut out, side == IndexSide::Unstaged);
    Ok(out)
}
