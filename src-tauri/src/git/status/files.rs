//! Repository file listing + text reads for the Files browser.
//!
//! Two listings: the worktree (what's actually on disk right now — tracked
//! files from the index, corrected by one status pass that adds untracked
//! (non-ignored) files and drops paths deleted from the worktree) and a
//! historical commit's full tree (the Files tab's commit view). The text reads
//! serve the read-only file viewer — worktree or commit blob alike; binary and
//! oversized files come back as flags, never as raw bytes.

use crate::num::{u64_from_usize, usize_from_u64};
use git2::{ObjectType, Oid, Status, TreeWalkMode, TreeWalkResult};
use std::collections::BTreeSet;

use crate::git::file_state;
use crate::git::read::{open, parse_oid};
use crate::git::types::{RepoFileContent, RepoFileTextError, RepoFiles};
use crate::git::worktree_fs::open_worktree_file;

/// Hard cap on bytes returned as viewer text. Beyond this the content is cut
/// at the cap (`truncated: true`) — a multi-megabyte string would stall the
/// webview for a file nobody scrolls to the end of.
const MAX_TEXT_BYTES: u64 = 2 * 1024 * 1024; // 2 MiB

/// Hard ceiling on the uncompressed blob size `commit_file_text` will inflate
/// into memory from the ODB. libgit2 has no partial ODB read, so blobs above
/// this threshold are flagged `truncated: true, text: None` from the ODB header
/// alone without allocating the object (e.g., 200 MB historical binaries).
pub(super) const MAX_COMMIT_BLOB_ALLOC_BYTES: u64 = 16 * 1024 * 1024; // 16 MiB

/// Hard cap on paths returned by [`list_repo_files`]. Beyond this the listing
/// is cut at the cap (`truncated: true`): a monorepo with hundreds of thousands
/// of paths would serialise megabytes over IPC and build a tree no one scrolls.
/// The path *suggester* (`suggest_tree_paths`) does not read this listing: it
/// walks the HEAD tree under its own node budget, so it never offers untracked
/// or uncommitted paths either.
pub(super) const MAX_REPO_FILES: usize = 50_000;

/// How many leading bytes are sniffed for a NUL to classify a file as binary
/// (same heuristic git itself uses for diff text detection).
const BINARY_SNIFF_BYTES: usize = 8000;

/// Index mode for a gitlink (submodule commit) entry — `git ls-files -s` mode
/// `160000` octal. Such entries reference a directory, not a blob.
const GITLINK_MODE: u32 = 0o160000;

/// Cut an already-sorted path set down to `cap`, reporting whether anything was
/// dropped. Split out from [`list_repo_files`] so the bound is testable without
/// materialising a repository of `cap + 1` real files.
pub(super) fn bound_paths(files: BTreeSet<String>, cap: usize) -> RepoFiles {
    let truncated = files.len() > cap;
    RepoFiles {
        paths: files.into_iter().take(cap).collect(),
        truncated,
    }
}

/// The full file tree of the commit `oid`, repo-relative and sorted — bounded
/// to [`MAX_REPO_FILES`], with `truncated` set when the tree holds more. This
/// is the Files tab's commit view: everything the commit snapshots, not just
/// the paths it changed. Blob entries only — gitlinks (submodule commits) are
/// skipped for the same reason [`list_repo_files`] skips them: the viewer
/// can't open one, so the row would be dead. The tree is immutable, so the
/// listing needs no status pass and no freshness guard.
pub fn list_commit_files(path: &str, oid: &str) -> Result<RepoFiles, git2::Error> {
    let repo = open(path)?;
    let tree = find_commit(&repo, oid)?.tree()?;

    let mut files: BTreeSet<String> = BTreeSet::new();
    // The walk root is a directory prefix that already ends in `/` ("" at the
    // tree's top), so `{root}{name}` is the repo-relative path (the same
    // join `suggest_tree_paths` uses).
    tree.walk(TreeWalkMode::PreOrder, |root, entry| {
        let Ok(name) = entry.name() else {
            // Skip non-UTF-8 entries so libgit2 never descends into a non-UTF-8
            // directory (descending would fail `git_tree_walk` when decoding
            // `root` as UTF-8 and drop valid siblings).
            return TreeWalkResult::Skip;
        };
        if entry.kind() == Some(ObjectType::Blob) {
            files.insert(format!("{root}{name}"));
        }
        // Trees recurse (PreOrder); gitlinks and anything else have no
        // children to visit and no text to list.
        TreeWalkResult::Ok
    })?;
    Ok(bound_paths(files, MAX_REPO_FILES))
}

/// Resolve an object id and require it to name a commit (not a blob, tree, or
/// tag) — the listing and the blob read both key on one.
fn find_commit<'repo>(
    repo: &'repo git2::Repository,
    oid: &str,
) -> Result<git2::Commit<'repo>, git2::Error> {
    let oid = parse_oid(repo, oid)?;
    repo.find_commit(oid)
}

/// Display form of an object id in error text (the write path's `short_oid`
/// stays module-private there — reads spell their own).
fn short_oid(oid: &str) -> &str {
    oid.get(..7).unwrap_or(oid)
}

/// Every file in the repository worktree, repo-relative and sorted — bounded to
/// [`MAX_REPO_FILES`], with `truncated` set when the repository has more.
pub fn list_repo_files(path: &str) -> Result<RepoFiles, git2::Error> {
    let repo = open(path)?;

    let mut files: BTreeSet<String> = BTreeSet::new();
    for entry in repo.index()?.iter() {
        // Skip gitlinks (submodule commits): they list a directory the viewer
        // can't open (repo_file_text refuses non-regular files), so they'd only
        // appear as dead rows.
        if entry.mode == GITLINK_MODE {
            continue;
        }
        if let Ok(p) = std::str::from_utf8(&entry.path) {
            files.insert(p.to_string());
        }
    }

    let mut opts = git2::StatusOptions::new();
    opts.update_index(false)
        .include_untracked(true)
        .recurse_untracked_dirs(true);
    for s in repo.statuses(Some(&mut opts))?.iter() {
        let Ok(p) = s.path() else { continue };
        let st = s.status();
        if st.contains(Status::WT_NEW) {
            files.insert(p.to_string());
        } else if st.contains(Status::WT_DELETED) {
            // In the index but gone from disk — the viewer couldn't open it.
            files.remove(p);
        }
    }

    // Bound only after the status pass: it both adds untracked paths and drops
    // deleted ones, so an earlier cut would keep rows the viewer can't open.
    Ok(bound_paths(files, MAX_REPO_FILES))
}

/// Read one worktree file's text for the viewer. `max_bytes` may only *lower*
/// the server cap, never raise it (mirrors `read_binary_blob`).
pub fn repo_file_text(
    path: &str,
    file: &str,
    max_bytes: Option<u64>,
) -> Result<RepoFileContent, RepoFileTextError> {
    let repo = open(path)?;
    let workdir = repo
        .workdir()
        .ok_or_else(|| git2::Error::from_str("repository has no working directory"))?;
    let state_scope = file_state::FileStateScope::capture(&repo, workdir, file)
        .map_err(|e| git2::Error::from_str(&format!("capture {file} scope: {e}")))?;
    // A gone path (or a leaf that is no longer a regular file) is `Missing`,
    // decided by the error kind, never by the OS's wording.
    let mut opened = match open_worktree_file(workdir, file) {
        Ok(Some(opened)) => opened,
        Ok(None) => {
            return Err(RepoFileTextError::Missing(format!(
                "open {file}: refusing non-regular worktree file: {file:?}"
            )));
        }
        Err(e)
            if matches!(
                e.kind(),
                std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory
            ) =>
        {
            return Err(RepoFileTextError::Missing(format!("open {file}: {e}")));
        }
        Err(e) => return Err(git2::Error::from_str(&format!("open {file}: {e}")).into()),
    };

    let cap = max_bytes.map_or(MAX_TEXT_BYTES, |m| m.min(MAX_TEXT_BYTES));
    // Even a display-only truncated read gets a one-byte bounded probe plus
    // descriptor/path coherence checks. Its flags and prefix therefore belong
    // to one stable leaf, while only a complete lossless read receives a lease.
    let snapshot = opened
        .read_prefix_coherent(usize_from_u64(cap))
        .map_err(|e| git2::Error::from_str(&format!("read {file}: {e}")))?;
    let size = snapshot.size;
    let truncated = snapshot.truncated;
    let bytes = snapshot.bytes;

    if bytes[..bytes.len().min(BINARY_SNIFF_BYTES)].contains(&0) {
        return Ok(RepoFileContent {
            text: None,
            size,
            truncated: false,
            binary: true,
            expected_state: None,
        });
    }

    let lossless_text = (!truncated && !bytes.contains(&0))
        .then(|| std::str::from_utf8(&bytes).ok())
        .flatten();
    let expected_state =
        lossless_text.map(|_| file_state::expected_state(&state_scope, snapshot.identity, &bytes));

    Ok(RepoFileContent {
        // Lossy: a truncated read can split a multi-byte character at the cap;
        // or a non-NUL file may not be UTF-8. The replacement character beats
        // failing the whole read, but no state lease is returned in either case
        // so this display-only text can never be written back destructively.
        text: Some(String::from_utf8_lossy(&bytes).into_owned()),
        size,
        truncated,
        binary: false,
        expected_state,
    })
}

/// Read one file's text as of commit `oid` for the viewer — the Files tab's
/// commit view opens blobs straight from that commit's tree, never from the
/// worktree, so history reads the bytes the commit actually recorded. The
/// read is inherently read-only (a commit is immutable): `expected_state` is
/// always `None`, which is also the frontend's edit gate. Binary and
/// oversized blobs come back as flags, exactly like [`repo_file_text`]; blobs
/// above [`MAX_COMMIT_BLOB_ALLOC_BYTES`] short-circuit from the ODB header
/// without inflating the object into memory.
pub fn commit_file_text(
    path: &str,
    oid: &str,
    file: &str,
) -> Result<RepoFileContent, RepoFileTextError> {
    commit_file_text_with_alloc_cap(path, oid, file, MAX_COMMIT_BLOB_ALLOC_BYTES)
}

/// Resolve a `/`-separated commit tree path by looking up each segment by its
/// exact bytes (`Tree::get_name`), rather than `Tree::get_path` (which treats
/// `\` as a separator on Windows and could resolve a Unix-created `dir\file.txt`
/// to `dir/file.txt`). Also rejects empty, traversal, and `.git` segments.
fn lookup_commit_blob(
    repo: &git2::Repository,
    root: git2::Tree<'_>,
    file: &str,
    oid: &str,
) -> Result<Oid, RepoFileTextError> {
    if file.is_empty() || file.starts_with('/') || file.contains('\0') {
        return Err(RepoFileTextError::Missing(format!(
            "refusing path in commit tree: {file:?}"
        )));
    }
    let segments: Vec<&str> = file.split('/').collect();
    if segments
        .iter()
        .any(|s| s.is_empty() || *s == "." || *s == ".." || s.eq_ignore_ascii_case(".git"))
    {
        return Err(RepoFileTextError::Missing(format!(
            "refusing path in commit tree: {file:?}"
        )));
    }

    let mut tree = root;
    for (idx, seg) in segments.iter().enumerate() {
        let (kind, entry_id) = {
            let entry = tree.get_name(seg).ok_or_else(|| {
                RepoFileTextError::Missing(format!(
                    "{file:?} is not present in commit {}",
                    short_oid(oid)
                ))
            })?;
            (entry.kind(), entry.id())
        };
        let is_last = idx + 1 == segments.len();
        if is_last {
            // gitlink (submodule commit) / tree entry — not a file blob to display.
            if kind != Some(ObjectType::Blob) {
                return Err(RepoFileTextError::Missing(format!(
                    "{file:?} is not a file in commit {}",
                    short_oid(oid)
                )));
            }
            return Ok(entry_id);
        }
        if kind != Some(ObjectType::Tree) {
            return Err(RepoFileTextError::Missing(format!(
                "{file:?} is not present in commit {}",
                short_oid(oid)
            )));
        }
        tree = repo.find_tree(entry_id)?;
    }
    unreachable!("non-empty segments always return on the last element")
}

pub(super) fn commit_file_text_with_alloc_cap(
    path: &str,
    oid: &str,
    file: &str,
    alloc_cap: u64,
) -> Result<RepoFileContent, RepoFileTextError> {
    let repo = open(path)?;
    let tree = find_commit(&repo, oid)?.tree()?;
    let blob_oid = lookup_commit_blob(&repo, tree, file, oid)?;

    // Size from the ODB header before loading, mirroring `repo_file_head_text`
    // and `read_binary_blob`: never inflate huge blobs past the allocation cap.
    let (size, _) = repo.odb().and_then(|odb| odb.read_header(blob_oid))?;
    let size = u64_from_usize(size);
    if size > alloc_cap {
        return Ok(RepoFileContent {
            text: None,
            size,
            truncated: true,
            binary: false,
            expected_state: None,
        });
    }

    let blob = repo.find_blob(blob_oid)?;
    let bytes = blob.content();
    let cap = usize_from_u64(MAX_TEXT_BYTES);
    let truncated = size > MAX_TEXT_BYTES;

    if bytes[..bytes.len().min(BINARY_SNIFF_BYTES)].contains(&0) {
        return Ok(RepoFileContent {
            text: None,
            size,
            truncated: false,
            binary: true,
            expected_state: None,
        });
    }

    Ok(RepoFileContent {
        // Lossy at the cap or for non-UTF-8 bytes, same as the worktree read:
        // the replacement character beats failing the whole view.
        text: Some(String::from_utf8_lossy(&bytes[..bytes.len().min(cap)]).into_owned()),
        size,
        truncated,
        binary: false,
        expected_state: None,
    })
}

/// The committed (HEAD) text of `file`, for the viewer/editor's uncommitted-
/// change gutter markers — the baseline the current buffer is diffed against.
/// `None` when there is nothing to diff against: an unborn HEAD, a path absent
/// from HEAD (untracked/new), a non-blob (submodule/dir), or a binary/oversized
/// blob (the gutter simply shows no markers there).
pub fn repo_file_head_text(path: &str, file: &str) -> Result<Option<String>, git2::Error> {
    let repo = open(path)?;
    // Any failure to resolve HEAD → the committed blob just means "no baseline"
    // (the gutter shows no markers), never a surfaced error: unborn branch, a
    // broken symref/missing object, an absent path, or a non-blob entry.
    let Ok(head) = repo.head() else {
        return Ok(None);
    };
    let Ok(tree) = head.peel_to_commit().and_then(|c| c.tree()) else {
        return Ok(None);
    };
    let Ok(entry) = tree.get_path(std::path::Path::new(file)) else {
        return Ok(None); // not present at HEAD (untracked / newly added)
    };
    if entry.kind() != Some(git2::ObjectType::Blob) {
        return Ok(None); // gitlink / tree — nothing to diff as text
    }
    baseline_text(&repo, entry.id())
}

pub fn index_file_text(path: &str, file: &str) -> Result<Option<String>, git2::Error> {
    let repo = open(path)?;
    let index = repo.index()?;
    let Some(entry) = index.get_path(std::path::Path::new(file), 0) else {
        return Ok(None);
    };
    baseline_text(&repo, entry.id)
}

fn baseline_text(repo: &git2::Repository, id: git2::Oid) -> Result<Option<String>, git2::Error> {
    // Size from the ODB header before loading the blob, so an oversized one is
    // never allocated.
    let Ok((size, _kind)) = repo.odb().and_then(|odb| odb.read_header(id)) else {
        return Ok(None);
    };
    if u64_from_usize(size) > MAX_TEXT_BYTES {
        return Ok(None);
    }
    let Ok(blob) = repo.find_blob(id) else {
        return Ok(None);
    };
    let bytes = blob.content();
    if bytes[..bytes.len().min(BINARY_SNIFF_BYTES)].contains(&0) {
        return Ok(None); // binary — no line-level baseline
    }
    Ok(Some(String::from_utf8_lossy(bytes).into_owned()))
}
