//! Repository opening, summary, and graph entry points.

use std::path::Path;

use git2::{Oid, Repository};

use crate::git::graph;
use crate::git::types::{
    DroppedPathKind, DroppedPathProbe, RepoGraph, RepoOpenError, RepoOpenErrorKind, RepoSummary,
};

/// Open the repository containing `path` (searches upward for `.git`), reading
/// the config files Git would (`GIT_CONFIG_GLOBAL` & co., see `config_env`).
/// Every repository open goes through this: config drives ignore rules,
/// attributes and remotes, and libgit2's ownership check reads
/// `safe.directory` from it, so a direct `Repository::discover` could refuse a
/// repository this opens.
pub fn open(path: &str) -> Result<Repository, git2::Error> {
    open_path(Path::new(path))
}

/// [`open`] for a path that is already a `Path`.
pub fn open_path(path: &Path) -> Result<Repository, git2::Error> {
    super::config_env::open_repo_path(path)
}

/// Parse a hex object id using `repo`'s object format (SHA-1 or SHA-256).
///
/// `Oid::from_str` always parses as SHA-1 even with `git2`'s `unstable-sha256`
/// feature enabled, so repository-scoped parses must go through this helper.
pub fn parse_oid(repo: &Repository, oid: &str) -> Result<Oid, git2::Error> {
    Oid::from_str_ext(oid, repo.object_format())
}

/// [`summary`] with the failure classified (GL-108): the frontend swaps a
/// moved/deleted repository for its dedicated missing-repo state instead of
/// showing the raw libgit2 message on the error bar.
pub fn summary_classified(path: &str) -> Result<RepoSummary, RepoOpenError> {
    summary(path).map_err(|e| classify_open_error(path, &e))
}

/// What a recorded repository path still resolves to. The single presence
/// probe behind both surfaces that judge a remembered path — a repo tab
/// ([`classify_open_error`]) and a recents row (`recents_status`) — so the same
/// path never gets two verdicts.
pub(super) enum Presence {
    /// No directory stands at the path anymore: deleted, moved, or replaced by
    /// a regular file. A file is a path that is gone, not a repository that
    /// lost its `.git`.
    Gone,
    /// A directory is still there, but libgit2 discovers no repository from it.
    NotARepository,
    /// The path still resolves to a repository.
    Repository(Repository),
}

impl Presence {
    /// The discovered handle, for callers that want to read from the repo.
    pub(super) fn repository(self) -> Option<Repository> {
        match self {
            Presence::Repository(repo) => Some(repo),
            _ => None,
        }
    }
}

/// Probe a remembered path: directory on disk, then [`open`].
pub(super) fn repo_presence(path: &str) -> Presence {
    if !std::path::Path::new(path).is_dir() {
        return Presence::Gone;
    }
    match open(path) {
        Ok(repo) => Presence::Repository(repo),
        Err(_) => Presence::NotARepository,
    }
}

/// Distinguish "the path is gone" and "the folder is no longer a repository"
/// from real open failures, via the shared [`repo_presence`] probe — a tab and
/// a recents row take the same decision from the same call. Only ever runs on
/// an already-failed open, so re-probing costs nothing in the success path (and
/// the discovered handle is dropped, not reused).
fn classify_open_error(path: &str, err: &git2::Error) -> RepoOpenError {
    let kind = match repo_presence(path) {
        Presence::Gone => RepoOpenErrorKind::Missing,
        _ if err.code() == git2::ErrorCode::NotFound => RepoOpenErrorKind::NotARepository,
        _ => RepoOpenErrorKind::Other,
    };
    let message = match kind {
        RepoOpenErrorKind::Missing => {
            format!("This repository can't be found at {path}. It may have been moved or deleted.")
        }
        RepoOpenErrorKind::NotARepository => {
            format!("The folder at {path} is not a git repository anymore.")
        }
        RepoOpenErrorKind::Other => err.message().to_string(),
    };
    RepoOpenError {
        kind,
        message,
        path: path.to_string(),
    }
}

/// The main checkout's path for a *linked* worktree — the stable repository
/// identity (GL-109/GL-110). A linked worktree's gitdir lives under
/// `<common>/worktrees/<name>`, and `commondir()` points back at the shared
/// gitdir, so opening the common dir yields the main worktree. Returns None for
/// the main worktree itself (its own path is the identity) and for a bare main
/// without a working tree (falls back to the bare gitdir).
pub(super) fn main_worktree_path(repo: &git2::Repository) -> Option<String> {
    if !repo.is_worktree() {
        return None;
    }
    let common = repo.commondir();
    let main = open_path(common).ok()?;
    main.workdir()
        .and_then(|p| p.to_str())
        .map(|s| s.trim_end_matches('/').to_string())
        .or_else(|| common.to_str().map(|s| s.trim_end_matches('/').to_string()))
}

/// The branch name a fresh (`unborn`) HEAD points at. HEAD is a symbolic ref
/// (`ref: refs/heads/<name>`) even before the first commit exists, so read its
/// target directly and strip the `refs/heads/` prefix. Returns None if HEAD is
/// missing or not a `refs/heads/` symbolic ref (never expected for an unborn
/// branch, but keeps the caller from surfacing a bogus name).
pub(super) fn unborn_branch_name(repo: &Repository) -> Option<String> {
    let head = repo.find_reference("HEAD").ok()?;
    head.symbolic_target()
        .ok()
        .flatten()?
        .strip_prefix("refs/heads/")
        .map(|s| s.to_string())
}

/// Canonical path keying a repository tab: the worktree root (trimmed of
/// trailing `/`), falling back to the gitdir for a bare repo — shared by
/// [`summary`] and [`probe_dropped_path`] so a folder drop and a folder pick
/// always agree on the tab key.
fn canonical_repo_path(repo: &Repository, fallback: &str) -> String {
    repo.workdir()
        .and_then(|p| p.to_str())
        .map(|s| s.trim_end_matches('/').to_string())
        .unwrap_or_else(|| repo.path().to_str().unwrap_or(fallback).to_string())
}

/// High-level state for the title bar / status area.
pub fn summary(path: &str) -> Result<RepoSummary, git2::Error> {
    let repo = open(path)?;
    let detached = repo.head_detached().unwrap_or(false);

    let head = repo.head();
    // An unborn HEAD (fresh `git init`, no commits yet) is a real state, not a
    // read failure — surfaced so the UI can say "No commits yet" instead of
    // the ambiguous "No branch" (GL-115).
    let unborn = matches!(&head, Err(e) if e.code() == git2::ErrorCode::UnbornBranch);
    let head = head.ok();
    let head_branch = if detached {
        None
    } else if unborn {
        // `repo.head()` failed, but HEAD is still a symbolic ref pointing at the
        // branch the first commit will create (e.g. `refs/heads/main`). Resolve
        // that name so consumers treat it like a checked-out branch for display,
        // even though it has no commits and no entry in the branch list yet
        // (GL-115 follow-up). The `unborn` flag keeps it distinguishable.
        unborn_branch_name(&repo)
    } else {
        head.as_ref()
            .and_then(|h| h.shorthand().ok())
            .map(|s| s.to_string())
    };
    let head_oid = head
        .and_then(|h| h.peel_to_commit().ok())
        .map(|c| c.id().to_string());

    Ok(RepoSummary {
        path: canonical_repo_path(&repo, path),
        workdir: repo.workdir().and_then(|p| p.to_str()).map(String::from),
        head_branch,
        head_oid,
        detached,
        unborn,
        is_worktree: repo.is_worktree(),
        main_path: main_worktree_path(&repo),
    })
}

/// Build the laid-out commit graph (delegates to [`graph::build`]).
pub fn commit_graph(path: &str, limit: usize) -> Result<RepoGraph, git2::Error> {
    let repo = open(path)?;
    graph::build(&repo, limit)
}

/// Classify a failed [`open`] probe on a non-file path. Only a real directory
/// where libgit2 found no repository (`ErrorCode::NotFound`) *and* no `.git`
/// entry stands at the path is a safe confirm-to-init candidate. A directory
/// with an existing `.git` entry (for example, a linked worktree whose `.git`
/// pointer file dangles after the main checkout moved — libgit2 reports
/// `NotFound` for that too) or any other non-`NotFound` open error (e.g.
/// `ErrorCode::Owner` dubious ownership / `safe.directory`, permission denied,
/// corrupt `.git`) routes through [`DroppedPathKind::Repository`] so `open_repo`
/// surfaces the real recovery/error state instead of offering `git init` and
/// risking deletion of the existing `.git` pointer.
fn classify_dropped_open_failure(
    err_code: git2::ErrorCode,
    is_dir: bool,
    has_dot_git: bool,
) -> DroppedPathKind {
    if !is_dir {
        DroppedPathKind::Missing
    } else if err_code == git2::ErrorCode::NotFound && !has_dot_git {
        DroppedPathKind::Folder
    } else {
        DroppedPathKind::Repository
    }
}

/// Classify the paths dropped onto the window (issue #717), one probe per
/// path, drop order preserved: a regular file is [`DroppedPathKind::File`], a
/// directory git can open (or one with an existing `.git` entry / non-`NotFound`
/// error such as dubious ownership or a dangling worktree pointer) is
/// [`DroppedPathKind::Repository`] with its canonical root when openable, a
/// plain directory with no `.git` entry is the [`DroppedPathKind::Folder`]
/// confirm-to-init candidate, and an absent path is [`DroppedPathKind::Missing`].
/// Pure local-disk reads — runs on the blocking pool like every other probe.
pub fn probe_dropped_paths(paths: &[String]) -> Vec<DroppedPathProbe> {
    paths.iter().map(|path| probe_dropped_path(path)).collect()
}

/// Resolve symlinks on `dir` (falling back to `dir` itself if canonicalization
/// fails) and return the nearest directory at or above it containing a `.git`
/// entry (file, directory, or symlink), matching libgit2's upward discovery
/// walk. Uses `symlink_metadata` so dangling `.git` symlinks and linked-worktree
/// pointer files whose target moved are still detected without following the
/// target.
fn nearest_dot_git_ancestor(dir: &Path) -> Option<String> {
    let resolved = std::fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
    resolved
        .ancestors()
        .find(|ancestor| std::fs::symlink_metadata(ancestor.join(".git")).is_ok())
        .and_then(|ancestor| ancestor.to_str())
        .map(|s| {
            #[cfg(windows)]
            let s = s.strip_prefix(r"\\?\").unwrap_or(s);
            s.trim_end_matches('/').to_string()
        })
}

/// The single-path probe behind [`probe_dropped_paths`]. The [`Repository`]
/// handle lives only inside this function: the command returns the classified
/// kind and the canonical root, never the handle.
fn probe_dropped_path(path: &str) -> DroppedPathProbe {
    let fs_path = std::path::Path::new(path);
    let (kind, repo_root) = if fs_path.is_file() {
        (DroppedPathKind::File, None)
    } else {
        // The open probe is the same one `open_repo` and `init_in_place` use,
        // so a dropped folder, a folder pick, and the init guard agree on what
        // is a repository.
        match open(path) {
            Ok(repo) => (
                DroppedPathKind::Repository,
                Some(canonical_repo_path(&repo, path)),
            ),
            Err(err) => {
                let is_dir = fs_path.is_dir();
                // Walk ancestors like libgit2 discovery so a dropped child
                // folder inside a broken/dangling linked worktree finds the
                // worktree root carrying `.git` and routes there for recovery
                // instead of offering a nested `git init`.
                let broken_root = if is_dir {
                    nearest_dot_git_ancestor(fs_path)
                } else {
                    None
                };
                let kind = classify_dropped_open_failure(err.code(), is_dir, broken_root.is_some());
                (kind, broken_root)
            }
        }
    };
    DroppedPathProbe {
        path: path.to_string(),
        kind,
        repo_root,
    }
}

#[cfg(test)]
mod tests {
    use super::summary_classified;
    use crate::git::read::recents_status;
    use crate::git::types::RepoOpenErrorKind;

    #[test]
    fn open_failures_are_classified() {
        let base = std::env::temp_dir().join(format!("gitlane-open-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let plain = base.join("not-a-repo");
        std::fs::create_dir_all(&plain).expect("create temp dir");
        let missing = base.join("gone");
        let file = base.join("a-file");
        std::fs::write(&file, b"not a repo").expect("write temp file");

        // A path that no longer exists → Missing, with a human message (never
        // the raw libgit2 "class=Os (2); code=NotFound" jargon).
        let err = summary_classified(&missing.to_string_lossy()).unwrap_err();
        assert_eq!(err.kind, RepoOpenErrorKind::Missing);
        assert!(!err.message.contains("class="));

        // A directory that exists but holds no repository → NotARepository
        // (the shared `repo_presence` probe found a directory, just no repo).
        let err = summary_classified(&plain.to_string_lossy()).unwrap_err();
        assert_eq!(err.kind, RepoOpenErrorKind::NotARepository);

        // A regular file where the repo used to be → Missing, and the recents
        // row says the same: one probe, one verdict per path (GL-376). This is
        // the input the two probes used to answer differently.
        let path = file.to_string_lossy().into_owned();
        let err = summary_classified(&path).unwrap_err();
        assert_eq!(
            err.kind,
            RepoOpenErrorKind::Missing,
            "a file at the path is gone, not a folder that stopped being a repo"
        );
        assert!(
            !recents_status(&[path])[0].exists,
            "the recents row agrees the file is missing"
        );

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn dropped_paths_are_classified() {
        let base = std::env::temp_dir().join(format!("gitlane-drop-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let repo_dir = base.join("a-repo");
        std::fs::create_dir_all(&repo_dir).expect("create temp dir");
        git2::Repository::init(&repo_dir).expect("init a scratch repository");
        let subdir = repo_dir.join("sub");
        std::fs::create_dir_all(&subdir).expect("create subdir");
        let plain = base.join("plain");
        std::fs::create_dir_all(&plain).expect("create plain dir");
        let file = base.join("a-file.txt");
        std::fs::write(&file, b"hi").expect("write temp file");
        let missing = base.join("gone");

        let probes = super::probe_dropped_paths(&[
            repo_dir.to_string_lossy().into_owned(),
            subdir.to_string_lossy().into_owned(),
            plain.to_string_lossy().into_owned(),
            file.to_string_lossy().into_owned(),
            missing.to_string_lossy().into_owned(),
        ]);
        assert_eq!(probes.len(), 5, "one probe per dropped path, order kept");

        // The repository itself: `repository` with its canonical root. libgit2
        // reports the workdir through the resolved path (macOS /var →
        // /private/var), so the expectation is canonicalized the same way.
        let expected_root = std::fs::canonicalize(&repo_dir)
            .unwrap()
            .to_string_lossy()
            .trim_end_matches('/')
            .to_string();
        assert_eq!(probes[0].kind, super::DroppedPathKind::Repository);
        assert_eq!(probes[0].repo_root.as_deref(), Some(expected_root.as_str()));

        // A subdirectory of a repository resolves to the repo's canonical root
        // — the drop opens the repository, not the subfolder.
        assert_eq!(probes[1].kind, super::DroppedPathKind::Repository);
        assert_eq!(probes[1].repo_root, probes[0].repo_root, "subdir re-roots");

        // A plain directory is the confirm-to-init candidate: no root offered.
        assert_eq!(probes[2].kind, super::DroppedPathKind::Folder);
        assert_eq!(probes[2].repo_root, None);

        // A regular file is ignored (a light toast, never an init prompt).
        assert_eq!(probes[3].kind, super::DroppedPathKind::File);
        assert_eq!(probes[3].repo_root, None);

        // A path that vanished between the drop and the probe is missing.
        assert_eq!(probes[4].kind, super::DroppedPathKind::Missing);
        assert_eq!(probes[4].repo_root, None);

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn bare_repo_subdir_matches_summary_canonical_root() {
        let base = std::env::temp_dir().join(format!("gitlane-drop-bare-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let bare = base.join("mirror.git");
        std::fs::create_dir_all(&bare).expect("create bare dir");
        git2::Repository::init_bare(&bare).expect("init bare repository");
        let objects = bare.join("objects");

        let bare_str = bare.to_string_lossy().into_owned();
        let expected = super::summary(&bare_str).expect("summary bare").path;
        let probes =
            super::probe_dropped_paths(&[bare_str, objects.to_string_lossy().into_owned()]);

        assert_eq!(probes[0].kind, super::DroppedPathKind::Repository);
        assert_eq!(probes[0].repo_root.as_deref(), Some(expected.as_str()));
        assert_eq!(probes[1].kind, super::DroppedPathKind::Repository);
        assert_eq!(
            probes[1].repo_root.as_deref(),
            Some(expected.as_str()),
            "a subdirectory of a bare repo must re-root to the bare gitdir, matching summary()"
        );

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn non_not_found_open_errors_never_offer_init_in_place() {
        // Dubious ownership (`ErrorCode::Owner`), an existing `.git` entry (such
        // as a dangling linked-worktree pointer where libgit2 returns NotFound),
        // or any other non-NotFound error on a directory must NOT classify as
        // `Folder` (which would offer `git init` over an existing repo/worktree).
        assert_eq!(
            super::classify_dropped_open_failure(git2::ErrorCode::Owner, true, false),
            super::DroppedPathKind::Repository
        );
        assert_eq!(
            super::classify_dropped_open_failure(git2::ErrorCode::GenericError, true, false),
            super::DroppedPathKind::Repository
        );
        assert_eq!(
            super::classify_dropped_open_failure(git2::ErrorCode::NotFound, true, true),
            super::DroppedPathKind::Repository
        );
        assert_eq!(
            super::classify_dropped_open_failure(git2::ErrorCode::NotFound, true, false),
            super::DroppedPathKind::Folder
        );
        assert_eq!(
            super::classify_dropped_open_failure(git2::ErrorCode::NotFound, false, false),
            super::DroppedPathKind::Missing
        );
    }

    #[test]
    fn dangling_worktree_git_file_and_its_subfolders_route_to_worktree_recovery() {
        // libgit2 returns ErrorCode::NotFound when a linked worktree's `.git`
        // file points to a missing gitdir (e.g. after the main checkout moved).
        // Dropping either the worktree itself or a nested subfolder inside it
        // must NOT classify as `Folder` (which would create a nested repo);
        // both route to the broken worktree root for recovery.
        let base =
            std::env::temp_dir().join(format!("gitlane-drop-dangling-wt-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let worktree = base.join("moved-worktree");
        let child = worktree.join("src/nested");
        std::fs::create_dir_all(&child).expect("create nested child dir");
        std::fs::write(
            worktree.join(".git"),
            b"gitdir: /nonexistent/moved-main/.git/worktrees/moved-worktree\n",
        )
        .expect("write dangling .git pointer");

        let expected_worktree = std::fs::canonicalize(&worktree)
            .unwrap()
            .to_string_lossy()
            .trim_end_matches('/')
            .to_string();
        let probes = super::probe_dropped_paths(&[
            worktree.to_string_lossy().into_owned(),
            child.to_string_lossy().into_owned(),
        ]);
        assert_eq!(probes[0].kind, super::DroppedPathKind::Repository);
        assert_eq!(
            probes[0].repo_root.as_deref(),
            Some(expected_worktree.as_str())
        );
        assert_eq!(probes[1].kind, super::DroppedPathKind::Repository);
        assert_eq!(
            probes[1].repo_root.as_deref(),
            Some(expected_worktree.as_str()),
            "subfolder of a broken linked worktree must route to the worktree root"
        );

        #[cfg(unix)]
        {
            // A symlink outside the broken worktree pointing into one of its
            // subfolders must resolve symlinks before checking ancestors, the
            // same way libgit2 discovery does.
            let external_link = base.join("external-symlink-to-child");
            std::os::unix::fs::symlink(&child, &external_link).expect("create directory symlink");
            let link_probes =
                super::probe_dropped_paths(&[external_link.to_string_lossy().into_owned()]);
            assert_eq!(link_probes[0].kind, super::DroppedPathKind::Repository);
            assert_eq!(
                link_probes[0].repo_root.as_deref(),
                Some(expected_worktree.as_str()),
                "symlink into a broken worktree subfolder must route to the worktree root"
            );
        }

        let _ = std::fs::remove_dir_all(&base);
    }
}
