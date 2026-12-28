//! Commit file-list and per-file commit diff reads.

use git2::Repository;

use crate::git::read::{open, parse_oid};
use crate::git::types::{DiffWhitespace, FileChange, FileDiff};

use super::diff::{DiffLayout, DiffLimit};
use super::tree_diff::{TreePair, tree_changes, tree_file_diff};

/// Resolve a commit's tree and its first parent's tree (or `None` for a root
/// commit) so a diff can be computed.
fn commit_trees<'repo>(
    repo: &'repo Repository,
    oid: &str,
) -> Result<(git2::Tree<'repo>, Option<git2::Tree<'repo>>), git2::Error> {
    let oid = parse_oid(repo, oid)?;
    let commit = repo.find_commit(oid)?;
    let tree = commit.tree()?;
    let parent = commit.parent(0).ok().and_then(|p| p.tree().ok());
    Ok((tree, parent))
}

/// Changed files in a commit (diff vs its first parent, or the empty tree for a
/// root commit). Stash commits union worktree, index, and untracked parents.
pub fn commit_files(path: &str, oid: &str) -> Result<Vec<FileChange>, git2::Error> {
    let repo = open(path)?;
    let parsed = parse_oid(&repo, oid)?;
    let commit = repo.find_commit(parsed)?;
    if super::stash::is_stash_oid(&repo, commit.id()) {
        return super::stash::stash_files(&repo, &commit);
    }
    let (tree, parent) = commit_trees(&repo, oid)?;
    let trees = TreePair {
        old: parent.as_ref(),
        new: Some(&tree),
        pair_renames: true,
    };
    tree_changes(&repo, trees)
}

/// Full diff for one file within a commit (vs its first parent).
pub fn commit_file_diff(
    path: &str,
    oid: &str,
    file: &str,
    limit: DiffLimit,
    whitespace: DiffWhitespace,
    layout: DiffLayout,
) -> Result<FileDiff, git2::Error> {
    let repo = open(path)?;
    let parsed = parse_oid(&repo, oid)?;
    let commit = repo.find_commit(parsed)?;
    if super::stash::is_stash_oid(&repo, commit.id()) {
        return super::stash::stash_file_diff(&repo, &commit, file, limit, whitespace, layout);
    }
    let (tree, parent) = commit_trees(&repo, oid)?;
    let trees = TreePair {
        old: parent.as_ref(),
        new: Some(&tree),
        pair_renames: true,
    };
    tree_file_diff(&repo, trees, file, limit, whitespace, layout)
}
