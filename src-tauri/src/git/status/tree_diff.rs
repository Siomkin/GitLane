//! Tree-to-tree diff reads shared by commits, ranges and stashes, so a file
//! list and its per-file diffs always agree on what is a rename.

use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::sync::{Arc, LazyLock, Mutex, PoisonError};

use git2::{Delta, Diff, DiffFindOptions, Oid, Repository, Tree};

use crate::git::types::{ChangeStatus, DiffWhitespace, FileChange, FileDiff};

use super::diff::{
    DiffLayout, DiffLimit, delta_to_file, diffs_to_changes, diffs_to_files, literal_file_options,
    populate_new_line_count, render_with_layout,
};

/// Above this many source × added file pairs only unchanged moves are paired:
/// comparing contents costs one step per pair. The same cutoff as git's default
/// `diff.renameLimit` (1 000 × 1 000).
pub(super) const MAX_RENAME_PAIRS: usize = 1_000_000;

const CACHE_ENTRIES: usize = 16;

/// The two trees being compared; `None` reads as empty.
#[derive(Clone, Copy)]
pub(super) struct TreePair<'a, 'repo> {
    pub old: Option<&'a Tree<'repo>>,
    pub new: Option<&'a Tree<'repo>>,
    /// List a moved file as one rename instead of a deletion plus an addition.
    pub pair_renames: bool,
}

type TreeIds = (Option<Oid>, Option<Oid>);
/// New path → old path of every rename (or copy) between two trees.
type Renames = Arc<HashMap<String, String>>;

/// The pairing behind recent file lists. Opening a file reuses it, both to match
/// its row and because pairing a large commit takes seconds.
static RENAMES: LazyLock<Mutex<VecDeque<(TreeIds, Renames)>>> = LazyLock::new(Default::default);

fn cached(ids: TreeIds) -> Option<Renames> {
    let cache = RENAMES.lock().unwrap_or_else(PoisonError::into_inner);
    let (_, renames) = cache.iter().find(|(key, _)| *key == ids)?;
    Some(Arc::clone(renames))
}

fn remember(ids: TreeIds, renames: Renames) {
    let mut cache = RENAMES.lock().unwrap_or_else(PoisonError::into_inner);
    cache.retain(|(key, _)| *key != ids);
    if cache.len() >= CACHE_ENTRIES {
        cache.pop_front();
    }
    cache.push_back((ids, renames));
}

/// The whole comparison with renames paired, and that pairing.
fn paired_diff<'repo>(
    repo: &'repo Repository,
    trees: TreePair<'_, '_>,
) -> Result<(Diff<'repo>, Renames), git2::Error> {
    let mut diff = repo.diff_tree_to_tree(trees.old, trees.new, None)?;
    // `diff.renames = copies` also pairs with files that are still there.
    let copies = repo
        .config()?
        .get_string("diff.renames")
        .is_ok_and(|rule| rule.eq_ignore_ascii_case("copies") || rule.eq_ignore_ascii_case("copy"));
    let added = diff.deltas().filter(|d| d.status() == Delta::Added).count();
    let sources = diff
        .deltas()
        .filter(|d| d.status() == Delta::Deleted || (copies && d.status() == Delta::Modified))
        .count();
    let mut find = DiffFindOptions::new();
    find.exact_match_only(sources.saturating_mul(added) > MAX_RENAME_PAIRS);
    // libgit2 otherwise tries only the first 1,000 sources (or `diff.renameLimit`)
    // for each added file and leaves later moves out.
    // shortcut: matching unchanged moves still visits every pair (1.8 s for 20,000
    // moved files), pair them by blob id if larger commits need to open faster.
    find.rename_limit(sources);
    diff.find_similar(Some(&mut find))?;

    let text = |path: Option<&Path>| path.map(|p| p.to_string_lossy().to_string());
    let renames: Renames = Arc::new(
        diff.deltas()
            .filter(|d| matches!(d.status(), Delta::Renamed | Delta::Copied))
            .filter_map(|d| Some((text(d.new_file().path())?, text(d.old_file().path())?)))
            .collect(),
    );
    let ids = (trees.old.map(Tree::id), trees.new.map(Tree::id));
    remember(ids, Arc::clone(&renames));
    Ok((diff, renames))
}

/// Changed files between the two trees.
pub(super) fn tree_changes(
    repo: &Repository,
    trees: TreePair<'_, '_>,
) -> Result<Vec<FileChange>, git2::Error> {
    if trees.pair_renames {
        return diffs_to_changes(&paired_diff(repo, trees)?.0);
    }
    diffs_to_changes(&repo.diff_tree_to_tree(trees.old, trees.new, None)?)
}

/// The path `file` was moved from, by the pairing its file list used.
fn renamed_from(
    repo: &Repository,
    trees: TreePair<'_, '_>,
    file: &str,
) -> Result<Option<String>, git2::Error> {
    let renames = match cached((trees.old.map(Tree::id), trees.new.map(Tree::id))) {
        Some(renames) => renames,
        None => paired_diff(repo, trees)?.1,
    };
    Ok(renames.get(file).cloned())
}

/// Full diff for one file between the two trees (see [`tree_changes`]).
pub(super) fn tree_file_diff(
    repo: &Repository,
    trees: TreePair<'_, '_>,
    file: &str,
    limit: DiffLimit,
    whitespace: DiffWhitespace,
    layout: DiffLayout,
) -> Result<FileDiff, git2::Error> {
    let mut out = render_with_layout(layout, limit, |context_lines, line_limit| {
        let mut opts = literal_file_options(file, whitespace, context_lines)?;
        let diff = repo.diff_tree_to_tree(trees.old, trees.new, Some(&mut opts))?;
        let result = diffs_to_files(&diff, line_limit, whitespace)?.pop();

        // The pathspec dropped any rename source, so a rename's new path comes back
        // as a whole-file add: diff it again with its old path let through.
        if trees.pair_renames
            && result
                .as_ref()
                .is_some_and(|f| f.status == ChangeStatus::Added)
            && let Some(old_path) = renamed_from(repo, trees, file)?
        {
            let mut opts = literal_file_options(file, whitespace, context_lines)?;
            opts.pathspec(old_path)?;
            let mut diff = repo.diff_tree_to_tree(trees.old, trees.new, Some(&mut opts))?;
            diff.find_similar(None)?;
            let paired = diff.deltas().position(|d| {
                matches!(d.status(), Delta::Renamed | Delta::Copied)
                    && d.new_file().path() == Some(Path::new(file))
            });
            if let Some(idx) = paired
                && let Some(renamed) = delta_to_file(&diff, idx, line_limit, whitespace)?
            {
                return Ok(renamed);
            }
        }

        Ok(result.unwrap_or_else(|| FileDiff {
            path: file.to_string(),
            status: ChangeStatus::Modified,
            ..Default::default()
        }))
    })?;
    populate_new_line_count(repo, &mut out, false);
    Ok(out)
}
