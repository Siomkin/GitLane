//! Commit-range file-list and per-file diff reads.

use git2::{DiffOptions, Repository};

use crate::git::read::open;
use crate::git::types::{ChangeStatus, DiffWhitespace, FileChange, FileDiff};

use super::diff::{
    DiffLayout, DiffLimit, diffs_to_changes, diffs_to_files, literal_file_options,
    populate_new_line_count, render_with_layout,
};

/// Git's empty tree in SHA-1 and SHA-256 repositories. A range that includes a
/// repository's first commit has nothing older to start from, so the frontend
/// sends this as its base (`emptyTreeOid`).
const EMPTY_TREES: [&str; 2] = [
    "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
    "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321",
];

pub(super) fn is_empty_tree(spec: &str) -> bool {
    EMPTY_TREES.contains(&spec)
}

/// Resolve any commit-ish (a SHA, "HEAD", a branch/tag name) to its tree, or
/// `None` for the empty tree: libgit2 diffs `None` as empty, but only knows the
/// SHA-1 empty tree by id. Used by the range-diff helpers so they accept the
/// same specifiers git does.
pub(super) fn tree_for<'a>(
    repo: &'a Repository,
    spec: &str,
) -> Result<Option<git2::Tree<'a>>, git2::Error> {
    if is_empty_tree(spec) {
        return Ok(None);
    }
    repo.revparse_single(spec)?.peel_to_tree().map(Some)
}

/// Changed files across a range `base..head`. Either side accepts any
/// commit-ish ("HEAD", a SHA, a branch), so this serves both "commit vs HEAD"
/// and "range between two commits". `base` is the older side (left tree).
pub fn diff_range(path: &str, base: &str, head: &str) -> Result<Vec<FileChange>, git2::Error> {
    let repo = open(path)?;
    let base_tree = tree_for(&repo, base)?;
    let head_tree = tree_for(&repo, head)?;

    let mut opts = DiffOptions::new();
    let diff = repo.diff_tree_to_tree(base_tree.as_ref(), head_tree.as_ref(), Some(&mut opts))?;
    diffs_to_changes(&diff)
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

    let mut out = render_with_layout(layout, limit, |context_lines, line_limit| {
        let mut opts = literal_file_options(file, whitespace, context_lines)?;
        let diff =
            repo.diff_tree_to_tree(base_tree.as_ref(), head_tree.as_ref(), Some(&mut opts))?;

        let mut files = diffs_to_files(&diff, line_limit, whitespace)?;
        Ok(files.pop().unwrap_or_else(|| FileDiff {
            path: file.to_string(),
            status: ChangeStatus::Modified,
            ..Default::default()
        }))
    })?;
    populate_new_line_count(&repo, &mut out, false);
    Ok(out)
}
