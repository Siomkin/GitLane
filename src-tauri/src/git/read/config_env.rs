//! Repository opening that reads the config files Git would (issue #670).
//!
//! libgit2 honours `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_SYSTEM` and
//! `GIT_CONFIG_NOSYSTEM` only for a repository opened with
//! `GIT_REPOSITORY_OPEN_FROM_ENV`; a plain `discover` always reads
//! `~/.gitconfig`. A user who points Git at another global file (often from
//! `~/.zshenv`, which the shell running an SSH command sources, so the remote
//! agent inherits it) gets `git config --global core.excludesFile …` written
//! there, and GitLane listed files Git ignores, and missed the file's
//! `includeIf`, attributes and `url.*.insteadOf` rules too.
//!
//! `FROM_ENV` also honours the variables that redirect a repository's
//! directories, index or discovery. GitLane always names the repository it
//! means, so an inherited one must never take effect: when any is present the
//! open falls back to a plain `discover`, which ignores them all (the config
//! location included, as before #670).
//!
//! Remaining libgit2 differences under `FROM_ENV`, both unchanged from before
//! #670: it still reads `$XDG_CONFIG_HOME/git/config` beside the override (Git
//! skips it; the override still wins any key both set), and an empty
//! `GIT_CONFIG_GLOBAL` falls back to `~/.gitconfig` rather than disabling
//! global config. Avoiding either would mean mutating libgit2's process-global
//! search paths, which also drives its default `git/ignore` lookup.

use std::ffi::OsStr;
use std::path::Path;

use git2::{Repository, RepositoryOpenFlags};

/// Which config files Git reads: the reason to open with `FROM_ENV`.
const CONFIG_LOCATION_VARS: &[&str] = &[
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_SYSTEM",
    "GIT_CONFIG_NOSYSTEM",
];

/// Everything else libgit2's `FROM_ENV` reads (`repository.c`): each changes
/// which repository, objects, index or refs an open sees.
const REDIRECT_VARS: &[&str] = &[
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_NAMESPACE",
    "GIT_CEILING_DIRECTORIES",
    "GIT_DISCOVERY_ACROSS_FILESYSTEM",
];

pub(super) fn open_repo_path(path: &Path) -> Result<Repository, git2::Error> {
    if opens_from_env(|key| std::env::var_os(key).is_some()) {
        // CROSS_FS matches `Repository::discover`, which searches across
        // filesystems.
        Repository::open_ext(
            path,
            RepositoryOpenFlags::CROSS_FS | RepositoryOpenFlags::FROM_ENV,
            std::iter::empty::<&OsStr>(),
        )
    } else {
        Repository::discover(path)
    }
}

/// `FROM_ENV` only when it changes which config files are read, and never when
/// it would also redirect the repository.
fn opens_from_env(is_set: impl Fn(&str) -> bool) -> bool {
    CONFIG_LOCATION_VARS.iter().any(|key| is_set(key))
        && !REDIRECT_VARS.iter().any(|key| is_set(key))
}

#[cfg(test)]
mod tests;
