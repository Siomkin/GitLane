//! Commit-range file-list and per-file diff reads.

use git2::Repository;

use crate::git::read::open;
use crate::git::types::{DiffWhitespace, FileChange, FileDiff};

use super::diff::{DiffLayout, DiffLimit};
use super::tree_diff::{TreePair, tree_changes, tree_file_diff};

/// Resolve any commit-ish (a SHA, "HEAD", a branch/tag name) to its tree.
/// Used by the range-diff helpers so they accept the same specifiers git does.
pub(super) fn tree_for<'a>(
    repo: &'a Repository,
    spec: &str,
) -> Result<git2::Tree<'a>, git2::Error> {
    repo.revparse_single(spec)?.peel_to_tree()
}

/// Changed files across a range `base..head`. Either side accepts any
/// commit-ish ("HEAD", a SHA, a branch), so this serves both "commit vs HEAD"
/// and "range between two commits". `base` is the older side (left tree).
pub fn diff_range(path: &str, base: &str, head: &str) -> Result<Vec<FileChange>, git2::Error> {
    let repo = open(path)?;
    let base_tree = tree_for(&repo, base)?;
    let head_tree = tree_for(&repo, head)?;
    let trees = TreePair {
        old: Some(&base_tree),
        new: Some(&head_tree),
        pair_renames: true,
    };
    tree_changes(&repo, trees)
}

/// Full diff for one file within a range `base..head` (see [`diff_range`]).
pub fn diff_range_file(
    path: &str,
    base: &str,
    head: &str,
    file: &str,
    limit: DiffLimit,
    whitespace: DiffWhitespace,
    layout: DiffLayout,
) -> Result<FileDiff, git2::Error> {
    let repo = open(path)?;
    let base_tree = tree_for(&repo, base)?;
    let head_tree = tree_for(&repo, head)?;
    let trees = TreePair {
        old: Some(&base_tree),
        new: Some(&head_tree),
        pair_renames: true,
    };
    tree_file_diff(&repo, trees, file, limit, whitespace, layout)
}
