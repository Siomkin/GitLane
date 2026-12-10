//! Creating a repository: `init` into a new directory (optionally seeding a
//! README and .gitignore), and `init_in_place` for a folder that already has
//! content.

use std::path::Path;

use super::super::error::WriteError;
use super::super::operands::{ensure_operand, ensure_safe_leaf};

/// Whether [`init`] seeds a `README.md` in the new repository.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Readme {
    /// Leave the new repository without a README.
    Skip,
    /// Write a `README.md` headed with the repository name.
    Seed,
}

impl Readme {
    /// The choice the IPC `readme` flag names.
    pub fn from_readme(readme: bool) -> Self {
        if readme { Self::Seed } else { Self::Skip }
    }
}

/// Initialize a new repository at `parent`/`name` on initial branch `branch`,
/// optionally seeding a README and a `.gitignore` template. Validates the target
/// isn't already a repo / a non-empty folder so init never lands the app on a
/// half-open or pre-existing repository. Returns the new repo's path.
pub fn init(
    parent: &str,
    name: &str,
    branch: &str,
    readme: Readme,
    gitignore: &str,
) -> Result<String, WriteError> {
    let parent = parent.trim().trim_end_matches('/');
    let name = name.trim();
    let branch = branch.trim();
    if parent.is_empty() {
        return Err("Choose a location for the new repository."
            .to_string()
            .into());
    }
    let parent_path = Path::new(parent);
    if !parent_path.is_absolute() {
        return Err("Choose an absolute location for the new repository."
            .to_string()
            .into());
    }
    if name.is_empty() {
        return Err("Enter a folder name for the new repository."
            .to_string()
            .into());
    }
    // Reject `.`/`..`/separators so the new repo is always a fresh child of the
    // chosen parent (shared with the clone destination leaf check).
    ensure_safe_leaf(name)?;
    let branch = if branch.is_empty() { "main" } else { branch };
    ensure_operand(name)?;
    ensure_operand(branch)?;

    let target_path = parent_path.join(name);
    let target = target_path.to_string_lossy().to_string();
    if target_path.join(".git").exists() {
        return Err(WriteError::AlreadyARepository(format!(
            "{target} is already a Git repository."
        )));
    }
    let non_empty = std::fs::read_dir(&target)
        .map(|mut entries| entries.next().is_some())
        .unwrap_or(false);
    if non_empty {
        return Err(format!(
            "The folder {target} already exists and isn't empty. Choose an empty folder or a different name."
        ).into());
    }
    // Remember whether the directory already existed: a rollback must only remove
    // a directory this init created, never one the user already had.
    let existed_before = target_path.exists();
    std::fs::create_dir_all(&target).map_err(|e| format!("Couldn't create {target}: {e}"))?;

    // Run init + seed files as one fallible unit so a failure after the directory
    // exists can be rolled back rather than leaving an orphaned empty/partial repo.
    let seeded = (|| -> Result<(), String> {
        super::super::cli::run_git_bare(&["init", "-b", branch, "--", &target])?;
        if readme == Readme::Seed {
            std::fs::write(target_path.join("README.md"), format!("# {name}\n"))
                .map_err(|e| format!("Couldn't write README.md: {e}"))?;
        }
        if let Some(contents) = gitignore_template(gitignore) {
            std::fs::write(target_path.join(".gitignore"), contents)
                .map_err(|e| format!("Couldn't write .gitignore: {e}"))?;
        }
        Ok(())
    })();

    if let Err(e) = seeded {
        if !existed_before {
            let _ = std::fs::remove_dir_all(&target);
        }
        return Err(e.into());
    }

    Ok(target)
}

/// Whether [`init_in_place`] may replace an existing broken or dangling `.git`
/// entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExistingDotGit {
    /// Missing-repo recovery (`MissingRepoScreen`, GL-153): replace a dangling
    /// `.git` pointer file and let `git init` repair a broken `.git` directory.
    Repair,
    /// Folder-drop init (issue #717): refuse if any `.git` entry exists
    /// (including a dangling linked-worktree pointer file or symlink) so a
    /// moved main checkout's worktree pointer is never deleted.
    Refuse,
}

/// Initialize an already-existing, possibly non-empty directory as a git
/// repository **in place** — the "Initialize as git repo" recovery action for
/// a folder that lost its `.git` (GL-108's `notARepository` case, GL-153) and
/// the folder-drop init flow (issue #717).
///
/// Unlike [`init`], this never scaffolds a README/`.gitignore` and never
/// rejects a non-empty directory (the whole point is adopting the user's
/// existing files); it refuses a path that isn't a real directory or is
/// already a *valid* repo, and under [`ExistingDotGit::Refuse`] refuses any
/// pre-existing `.git` entry untouched. Returns the canonical repo path from
/// the post-init open probe (same normalization as
/// [`crate::git::read::summary_classified`]).
pub fn init_in_place(path: &str, existing_git: ExistingDotGit) -> Result<String, WriteError> {
    if path.trim().is_empty() {
        return Err("Choose a folder to initialize.".to_string().into());
    }
    ensure_operand(path)?;
    let target_path = std::path::Path::new(path);
    if !target_path.is_dir() {
        return Err(format!("{path} is not a folder.").into());
    }
    // Block only when libgit2 can open the repo — the same probe `open_repo`
    // uses — so this action never disagrees with the missing-repo screen's
    // `notARepository` classification (GL-153 review). A broken or
    // partially-initialized `.git` still fails that probe and is repaired by
    // `git init` below under `ExistingDotGit::Repair`; only a genuinely
    // openable repo is rejected as `AlreadyARepository`.
    if crate::git::read::summary_classified(path).is_ok() {
        return Err(WriteError::AlreadyARepository(format!(
            "{path} is already a Git repository — try Retry to open it."
        )));
    }
    let dot_git = target_path.join(".git");
    match existing_git {
        ExistingDotGit::Refuse => {
            if std::fs::symlink_metadata(&dot_git).is_ok() {
                return Err(format!(
                    "{path} already contains a .git entry — open or repair it instead of initializing a new repository."
                )
                .into());
            }
        }
        ExistingDotGit::Repair => {
            // A `.git` *file* (a linked worktree's gitdir pointer) that failed
            // the open probe above is dangling — unlike a `.git` *directory*,
            // which `init` repairs in place (tested above), git refuses to
            // `init` over a `.git` file at all, even a broken one, so remove it
            // first under explicit `Repair` (GL-153 review). Never unlink
            // `.git` under `Refuse` so the folder-drop path cannot remove a
            // worktree pointer even if one appears concurrently.
            if dot_git.is_file() {
                std::fs::remove_file(&dot_git)
                    .map_err(|e| format!("Couldn't remove the stale .git file at {path}: {e}"))?;
            }
        }
    }
    super::super::cli::run_git_bare(&["init", "--", path])?;
    crate::git::read::summary_classified(path)
        .map(|summary| summary.path)
        .map_err(WriteError::Open)
}

/// Starter `.gitignore` contents for a named template, or `None` for "None" /
/// any unknown name (in which case no `.gitignore` is written). Deliberately
/// small, common-case templates rather than a full template library.
pub(super) fn gitignore_template(name: &str) -> Option<&'static str> {
    match name.trim().to_ascii_lowercase().as_str() {
        "node" => Some("node_modules/\ndist/\nbuild/\n*.log\n.env\n.env.local\n.DS_Store\n"),
        "rust" => Some("/target\n**/*.rs.bk\nCargo.lock\n.DS_Store\n"),
        "python" => Some("__pycache__/\n*.py[cod]\n.venv/\nvenv/\n*.egg-info/\n.env\n.DS_Store\n"),
        "macos" => Some(".DS_Store\n.AppleDouble\n.LSOverride\n._*\n.Spotlight-V100\n.Trashes\n"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::{ExistingDotGit, init_in_place};

    #[test]
    fn refuse_policy_preserves_dangling_worktree_git_file() {
        let base = std::env::temp_dir().join(format!(
            "gitlane-init-refuse-dangling-wt-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).expect("create temp dir");
        let pointer = b"gitdir: /nonexistent/moved-main/.git/worktrees/wt\n";
        std::fs::write(base.join(".git"), pointer).expect("write dangling .git pointer");

        let err = init_in_place(&base.to_string_lossy(), ExistingDotGit::Refuse)
            .expect_err("Refuse policy must reject an existing .git entry");
        assert!(
            err.to_string().contains(".git"),
            "error should explain the existing .git entry: {err}"
        );
        assert_eq!(
            std::fs::read(base.join(".git")).expect("read preserved .git pointer"),
            pointer,
            "dangling .git worktree pointer file must remain untouched"
        );

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn refuse_policy_initializes_plain_directory() {
        let base =
            std::env::temp_dir().join(format!("gitlane-init-refuse-plain-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).expect("create temp dir");
        std::fs::write(base.join("notes.txt"), b"hello\n").expect("write file");

        let result = init_in_place(&base.to_string_lossy(), ExistingDotGit::Refuse)
            .expect("Refuse policy should initialize a genuinely plain folder");
        let expected = std::fs::canonicalize(&base)
            .unwrap()
            .to_string_lossy()
            .trim_end_matches('/')
            .to_string();
        assert_eq!(result, expected);
        assert!(base.join(".git").is_dir());
        assert!(base.join("notes.txt").exists());

        let _ = std::fs::remove_dir_all(&base);
    }
}
