//! The in-progress merge/sequencer operation and the conflicted files it left.

use serde::{Deserialize, Serialize};

/// The in-progress merge/sequencer operation that left the repo in a conflicted
/// or mid-operation state — mapped from libgit2's `RepositoryState`, so a
/// rebase/cherry-pick/revert started from a terminal is detected too. `Carry`
/// is GitLane's own worktree-handoff carry (GL-74), not a git state.
///
/// Also the `kind` argument of `continue_operation` / `abort_operation` /
/// `skip_operation`, so an unknown word fails to deserialize at the command
/// boundary instead of reaching the write as "no active operation".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OperationKind {
    Merge,
    Rebase,
    CherryPick,
    Revert,
    Carry,
    /// Unmerged index entries without a git sequencer state or carry marker
    /// (e.g. `git stash apply`/`pop`, `git apply -3`, `git checkout -m`).
    Unmerged,
    None,
}

impl OperationKind {
    /// The wire word (`"cherry-pick"`, …), used in user-facing copy.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Merge => "merge",
            Self::Rebase => "rebase",
            Self::CherryPick => "cherry-pick",
            Self::Revert => "revert",
            Self::Carry => "carry",
            Self::Unmerged => "unmerged",
            Self::None => "none",
        }
    }

    /// The git subcommand that drives this operation (`git <sub> --continue`),
    /// or `None` for non-sequencer states (`Carry`, `Unmerged`) and idle.
    pub fn subcommand(self) -> Option<&'static str> {
        match self {
            Self::Merge | Self::Rebase | Self::CherryPick | Self::Revert => Some(self.as_str()),
            Self::Carry | Self::Unmerged | Self::None => Option::None,
        }
    }
}

/// Which whole side of a conflicted file to take — the `side` argument of
/// `accept_conflict_side`, so an unknown word fails to deserialize at the
/// command boundary.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ConflictSide {
    /// The current branch (index stage 2).
    Ours,
    /// The incoming change (index stage 3).
    Theirs,
}

impl ConflictSide {
    /// The wire word, used in user-facing copy.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ours => "ours",
            Self::Theirs => "theirs",
        }
    }

    /// The `git checkout` flag that takes this side.
    pub fn flag(self) -> &'static str {
        match self {
            Self::Ours => "--ours",
            Self::Theirs => "--theirs",
        }
    }

    /// This side's unmerged index stage, as `git ls-files -u` prints it.
    pub fn stage(self) -> &'static str {
        match self {
            Self::Ours => "2",
            Self::Theirs => "3",
        }
    }
}

/// A non-drivable in-progress git state surfaced as a read-only advisory (not
/// the conflict workspace). These have no in-app continue/abort — the banner
/// points the user at the terminal — so they stay out of [`OperationKind`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum OperationAdvisory {
    ApplyMailbox,
    Bisect,
    /// The repo is clean or in a drivable operation.
    #[serde(rename = "")]
    None,
}

/// Drives the conflict-resolution workflow.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationStatus {
    pub kind: OperationKind,
    /// True when the operation supports `--skip` (rebase/cherry-pick/revert).
    pub can_skip: bool,
    /// Unmerged (conflicted) paths still needing resolution. Empty when the
    /// operation has no outstanding conflicts (e.g. all already staged).
    pub conflicts: Vec<ConflictFile>,
    pub advisory: OperationAdvisory,
}

/// How one conflicted (unmerged) path should be resolved in the UI.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ConflictKind {
    /// Both sides changed, line-mergeable.
    Text,
    /// Both sides changed, not line-mergeable (or a symlink/gitlink).
    Binary,
    /// One side (or both) removed the file.
    Deleted,
}

/// One conflicted (unmerged) path in the index.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFile {
    pub path: String,
    pub kind: ConflictKind,
    /// For the [`ConflictKind::Deleted`] kind, which side removed it:
    /// "ours" | "theirs", or "both" for a both-deleted (DD) conflict. Empty
    /// for text/binary conflicts.
    pub deleted_side: String,
}

/// The raw conflicted content of one text file — the worktree copy git wrote
/// with `<<<<<<< / ======= / >>>>>>>` markers — for the in-app editor to parse
/// into hunks. The frontend owns the marker parsing (pure + testable).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFileContent {
    pub path: String,
    pub content: String,
    /// True when the content can't be line-merged — the file is binary, or
    /// [`too_large`](Self::too_large) (no marker content; the editor offers a
    /// whole-file ours/theirs choice instead).
    pub binary: bool,
    /// True when the file is past the worktree read cap (8 MiB), so it is too
    /// large to merge line by line. Always comes with `binary: true`.
    pub too_large: bool,
    /// The common ancestor (index stage 1). `None` for an add/add conflict, an
    /// unusable ancestor blob, or a file that is already staged.
    pub base: Option<String>,
    /// Our version (index stage 2); `None` once the file is staged.
    pub ours: Option<String>,
    /// Their version (index stage 3); `None` once the file is staged.
    pub theirs: Option<String>,
}
