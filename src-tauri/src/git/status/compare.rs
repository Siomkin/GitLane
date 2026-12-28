//! Two-endpoint comparison reads: branch/commit ranges and working-tree diffs.
//!
//! `head = Some(spec)` compares two commit-ishes (`base..head`); `head = None`
//! compares `base` against the current working tree (index + worktree). Both
//! reuse the shared diff helpers so the file list and per-file diffs match the
//! rest of the review surfaces.

use git2::{DiffOptions, Oid, Repository};

use crate::git::read::open;
use crate::git::types::{ChangeStatus, CompareResult, DiffWhitespace, FileChange, FileDiff};

use super::diff::{
    DiffLayout, DiffLimit, diffs_to_changes, diffs_to_files, literal_file_options,
    populate_new_line_count, render_with_layout,
};
use super::range::{diff_range, diff_range_file, is_empty_tree, tree_for};
use super::working::renamed_diff;

fn commit_oid(repo: &Repository, spec: &str) -> Result<Oid, git2::Error> {
    Ok(repo.revparse_single(spec)?.peel_to_commit()?.id())
}

/// How many commits `head` is ahead of and behind `base`. The empty tree stands
/// before the first commit, so the other side's whole history counts.
fn commit_distance(
    repo: &Repository,
    base: &str,
    head: &str,
) -> Result<(usize, usize), git2::Error> {
    let history = |spec: &str| {
        let mut walk = repo.revwalk()?;
        walk.push(commit_oid(repo, spec)?)?;
        walk.try_fold(0, |count, oid| oid.map(|_| count + 1))
    };
    match (is_empty_tree(base), is_empty_tree(head)) {
        (false, false) => repo.graph_ahead_behind(commit_oid(repo, head)?, commit_oid(repo, base)?),
        (true, false) => Ok((history(head)?, 0)),
        (false, true) => Ok((0, history(base)?)),
        (true, true) => Ok((0, 0)),
    }
}

/// Build the diff for `base..head`, where `head = None` means the working tree.
fn build_diff<'a>(
    repo: &'a Repository,
    base: &str,
    head: Option<&str>,
    opts: &mut DiffOptions,
) -> Result<git2::Diff<'a>, git2::Error> {
    let base_tree = tree_for(repo, base)?;
    match head {
        Some(head) => {
            let head_tree = tree_for(repo, head)?;
            repo.diff_tree_to_tree(base_tree.as_ref(), head_tree.as_ref(), Some(opts))
        }
        None => {
            opts.update_index(false);
            repo.diff_tree_to_workdir_with_index(base_tree.as_ref(), Some(opts))
        }
    }
}

/// Changed files plus aggregate add/del and ahead/behind for a comparison.
pub fn compare_refs(
    path: &str,
    base: &str,
    head: Option<&str>,
) -> Result<CompareResult, git2::Error> {
    let repo = open(path)?;
    let files: Vec<FileChange> = match head {
        Some(head) => diff_range(path, base, head)?,
        None => {
            let mut diff = build_diff(&repo, base, None, &mut DiffOptions::new())?;
            diff.find_similar(None)?;
            diffs_to_changes(&diff)?
        }
    };

    let add = files.iter().map(|f| f.add).sum();
    let del = files.iter().map(|f| f.del).sum();

    // Commit distance is only meaningful between two commits; a working-tree
    // comparison has no second commit to count against.
    let (ahead, behind) = match head {
        Some(head) => commit_distance(&repo, base, head)?,
        None => (0, 0),
    };

    Ok(CompareResult {
        files,
        add,
        del,
        ahead,
        behind,
    })
}

/// Full diff for one file within a comparison (see [`compare_refs`]).
pub fn compare_file_diff(
    path: &str,
    base: &str,
    head: Option<&str>,
    file: &str,
    limit: DiffLimit,
    whitespace: DiffWhitespace,
    layout: DiffLayout,
) -> Result<FileDiff, git2::Error> {
    if let Some(head) = head {
        return diff_range_file(path, base, head, file, limit, whitespace, layout);
    }
    let repo = open(path)?;
    let mut out = render_with_layout(layout, limit, |context_lines, line_limit| {
        let mut opts = literal_file_options(file, whitespace, context_lines)?;
        let mut diff = build_diff(&repo, base, head, &mut opts)?;
        diff.find_similar(None)?;

        let mut files = diffs_to_files(&diff, line_limit, whitespace)?;
        let result = files.pop();

        // The pathspec dropped any rename source, so a rename's new path comes back
        // as a whole-file add. Re-pair it against the comparison's deletions with the
        // same rename detection `compare_refs` lists with (see `working::file_diff`).
        // A failing probe falls through to the plain result.
        let looks_added = result
            .as_ref()
            .is_none_or(|f| matches!(f.status, ChangeStatus::Added | ChangeStatus::Untracked));
        if looks_added {
            let compare = |opts: &mut DiffOptions| build_diff(&repo, base, head, opts);
            if let Ok(Some(renamed)) =
                renamed_diff(file, line_limit, whitespace, context_lines, compare, None)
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
    populate_new_line_count(&repo, &mut out, head.is_none());
    Ok(out)
}
