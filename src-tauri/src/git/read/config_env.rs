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
//! directories, index or refs. GitLane always names the repository it means,
//! so an inherited one must never take effect: when any is present the open
//! falls back to a plain `discover`, which ignores them all (the config
//! location included, as before #670). Variables that cannot redirect an open
//! of a named path (`GIT_DIR`, `GIT_CEILING_DIRECTORIES`) do not, so a user who
//! exports them still gets the override honoured.
//!
//! Remaining libgit2 differences under `FROM_ENV`, both unchanged from before
//! #670: it still reads `$XDG_CONFIG_HOME/git/config` beside the override (Git
//! skips it), and an empty `GIT_CONFIG_GLOBAL` falls back to `~/.gitconfig`
//! rather than disabling global config. For the XDG file that means the
//! override wins only single-valued keys both files set; keys only the XDG
//! file sets, and multi-valued ones (`include.path`, `safe.directory`,
//! `url.*.insteadOf`), still add to it, and a malformed XDG file still fails
//! the config read. Avoiding either would mean mutating libgit2's
//! process-global search paths, which also drives its default `git/ignore`
//! lookup.

use std::ffi::{OsStr, OsString};
use std::path::Path;

use git2::{Repository, RepositoryOpenFlags};

/// Which config files Git reads: the reason to open with `FROM_ENV`.
const CONFIG_LOCATION_VARS: &[&str] = &[
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_SYSTEM",
    "GIT_CONFIG_NOSYSTEM",
];

/// The `FROM_ENV` variables that would change which repository, objects,
/// index or refs this open sees (`repository.c`). Not listed, because they
/// cannot redirect an open that names its path: `GIT_DIR` (read only without
/// a start path) and `GIT_CEILING_DIRECTORIES` (read only without a ceiling
/// list, and git2 always passes one, empty).
const REDIRECT_VARS: &[&str] = &[
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_NAMESPACE",
];

/// A valid value can only add the `CROSS_FS` this open already passes; one
/// libgit2 cannot parse as a boolean would fail the open instead.
const ACROSS_FS_VAR: &str = "GIT_DISCOVERY_ACROSS_FILESYSTEM";

pub(super) fn open_repo_path(path: &Path) -> Result<Repository, git2::Error> {
    if opens_from_env(|key| std::env::var_os(key)) {
        // CROSS_FS matches `Repository::discover`, which searches across
        // filesystems. The empty ceiling list (non-null in git2) also keeps
        // libgit2 from reading `GIT_CEILING_DIRECTORIES`, as discover does.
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
/// it would also redirect the repository or fail on a malformed variable.
fn opens_from_env(var: impl Fn(&str) -> Option<OsString>) -> bool {
    let across_fs_breaks_open = var(ACROSS_FS_VAR).is_some_and(|value| {
        value
            .to_str()
            .is_none_or(|v| git2::Config::parse_bool(v).is_err())
    });
    CONFIG_LOCATION_VARS.iter().any(|key| var(key).is_some())
        && !REDIRECT_VARS.iter().any(|key| var(key).is_some())
        && !across_fs_breaks_open
}

#[cfg(test)]
mod tests;
