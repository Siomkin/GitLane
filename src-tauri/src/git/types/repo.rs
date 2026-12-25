//! Repository identity: the open-repo summary, open failures, recents, detected
//! forge, remotes, and the commit identity applied to a repo.

use serde::{Deserialize, Serialize};

use super::{MergeMethod, PrStateAction};

/// High-level repository state shown in the title bar / status area.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoSummary {
    pub path: String,
    pub workdir: Option<String>,
    pub head_branch: Option<String>,
    pub head_oid: Option<String>,
    /// True when HEAD is detached (not on a branch).
    pub detached: bool,
    /// True when HEAD is unborn (fresh `git init`, no commits yet) — a real
    /// state, distinct from a read failure, so the UI can say "No commits yet"
    /// (GL-115).
    pub unborn: bool,
    /// True when this checkout is a *linked* worktree (not the main one).
    pub is_worktree: bool,
    /// The main checkout's path for a linked worktree — the stable repository
    /// identity that tab grouping and per-repo state key on (GL-109/GL-110).
    /// None for the main worktree itself (its own `path` is the identity).
    pub main_path: Option<String>,
}

/// Why `open_repo` failed, classified so the frontend can give a moved/deleted
/// repository its dedicated missing-repo state instead of the raw libgit2
/// message (GL-108). Historically the one structured IPC error; it now converts
/// into the boundary's `CommandError` (`missingPath` / `notARepository` /
/// `internal`, with `path`) like every other failure — see `types/error.rs`.
/// The classification has to happen in Rust because only this side can
/// distinguish "path gone" from "not a repo" without matching on libgit2 text.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoOpenError {
    pub kind: RepoOpenErrorKind,
    /// Human-readable message (no libgit2 class/code jargon) for the error bar
    /// fallback when the failure isn't the missing-repo kind.
    pub message: String,
    /// The path the open was attempted with, echoed back for the missing state.
    pub path: String,
}

/// Classification of an [`RepoOpenError`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RepoOpenErrorKind {
    /// The path no longer exists on disk — moved, deleted, or on an unmounted
    /// volume (so a retry after re-mounting is a real recovery path).
    Missing,
    /// The path exists but no longer resolves to a git repository.
    NotARepository,
    /// Any other open failure (permissions, corruption, …) — error-bar material.
    Other,
}

/// Presence + current branch of a previously-opened repository path, for the
/// onboarding "Recent" list and the tab strip's session-restore probe
/// (GL-109/GL-110 share this shape). `exists: false` flags a path that no
/// longer resolves on disk so the UI can mark it "Missing" / drop the tab.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentStatus {
    pub path: String,
    pub exists: bool,
    /// Currently checked-out branch (short name), or None when detached / gone.
    pub branch: Option<String>,
    /// True when the path is a *linked* worktree of some repository.
    pub is_worktree: bool,
    /// The main checkout's path when `is_worktree` (see [`RepoSummary`]).
    pub main_path: Option<String>,
}

/// What a path dropped onto the window resolves to on this disk (issue #717).
/// One classification per dropped path, in drop order, so the frontend can
/// decide open vs. confirm-to-init vs. ignore without touching the filesystem
/// itself. Pure local-disk probe — a dropped SSH locator is not a local path
/// and never reaches this command.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DroppedPathProbe {
    /// The dropped path, echoed back.
    pub path: String,
    /// The verdict (file / missing / plain folder / repository).
    pub kind: DroppedPathKind,
    /// The canonical repository root when `kind` is `repository` (the worktree
    /// root, or the gitdir for a bare repo) — the same normalization as
    /// [`crate::git::read::summary_classified`], so handing `repoRoot` to
    /// `loadRepo` opens exactly the tab a folder pick would.
    pub repo_root: Option<String>,
}

/// Classification of a [`DroppedPathProbe`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DroppedPathKind {
    /// A regular file: not a folder, so the drop ignores it (a light toast,
    /// never an error dialog).
    File,
    /// Nothing (or nothing listable) stands at the path anymore — it was
    /// deleted or moved between the drop and the probe; silently skipped.
    Missing,
    /// A directory that git cannot open as a repository: the confirm-to-init
    /// candidate (`git init` in place on the user's explicit yes).
    Folder,
    /// A directory git opens as a repository (the dropped folder itself or an
    /// ancestor of it): open its canonical root as a tab, focusing the
    /// existing one when that root is already open.
    Repository,
}

/// Remote-forge summary for the toolbar provider indicator. Pure libgit2
/// detection from the configured remote URLs — no network or auth probing.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoForge {
    /// True when the repo has at least one remote with a non-empty URL.
    pub has_remote: bool,
    /// Lowercase forge key ("github", "gitlab", …). None when there is no
    /// remote or the host is not a recognised forge.
    pub kind: Option<String>,
    /// Human-readable forge label ("GitHub", "GitLab", …). None when unclassified.
    pub forge: Option<String>,
    /// Remote host (e.g. "github.com"). None when no remote URL is configured.
    pub host: Option<String>,
    /// Browser URL for the repo (`https://host/owner/repo`), derived from the
    /// remote URL. None when no path can be parsed (e.g. no remote).
    pub web_url: Option<String>,
    /// What GitLane can do with pull requests on this forge, declared once by
    /// its provider adapter. None when no remote is configured or the host is
    /// not a recognised pull-request forge.
    pub capabilities: Option<ForgeCapabilities>,
    /// Primary configured git remote whose effective push URL matches the
    /// repository resolved by the active PR provider, or `None` when no
    /// configured remote pushes to that repository (for example, a fork with
    /// `gh repo set-default` pointing at the parent).
    pub pr_remote: Option<String>,
    /// All configured git remotes whose effective push URLs exclusively match
    /// the resolved PR repository (default remote first, then config order),
    /// so same-repository remote aliases are accepted alongside `pr_remote`.
    pub pr_remotes: Vec<String>,
    /// Identifies the PR repository seen by the dialog across publish and create.
    pub pr_repository_id: Option<String>,
}

/// The pull-request features one forge's adapter implements. The single
/// declaration every frontend gate, menu entry and legend derives from; a
/// feature marked absent here is one the adapter refuses.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeCapabilities {
    /// A pull request can be opened from GitLane.
    pub create: bool,
    /// The merge methods the forge accepts.
    pub merge_methods: &'static [MergeMethod],
    /// The lifecycle changes (close / reopen / ready) the forge accepts.
    pub state_actions: &'static [PrStateAction],
    /// Merging can also delete the source branch.
    pub delete_branch: bool,
    /// Stacked pull requests (a GitHub feature).
    pub stacks: bool,
}

/// A single configured git remote, for the Repository settings → Remotes panel.
/// Pure libgit2 read of `.git/config`; provider classification of the URL is
/// done on the frontend (shared with the add/edit validation).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteInfo {
    /// Remote name (e.g. "origin").
    pub name: String,
    /// Fetch URL.
    pub fetch_url: String,
    /// Push URL — equals the fetch URL unless a separate `pushurl` is set.
    pub push_url: String,
    /// True for the repo's default (fetch/upstream) remote: the current branch's
    /// upstream remote, else "origin", else the first remote. Not the push
    /// remote — `pushRemote` / `remote.pushDefault` are not consulted.
    pub is_default: bool,
    /// Explicit per-remote forge override from `remote.<name>.gitlaneForge`
    /// (e.g. `"gitea"`, `"forgejo"`, `"gitlab"`), when configured.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forge_override: Option<String>,
    /// Explicit per-remote Web/API base URL override from
    /// `remote.<name>.gitlaneWebUrl` (e.g. `"https://git.example.com:3000"`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web_url_override: Option<String>,
    /// Browser URL of the repository this remote pushes to. `None` when the push
    /// URL has no web page (a local path, or nothing parseable).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web_url: Option<String>,
}

/// Result of an explicit, unauthenticated server probe (`probe_remote_forge`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeProbeResult {
    /// Detected forge key (`"gitea"`, `"forgejo"`), or `None` when not recognized.
    pub kind: Option<String>,
    /// Server-reported version string (e.g. `"1.23.4"`), when available.
    pub version: Option<String>,
    /// Canonicalized Web/API base URL that was probed.
    pub web_url: String,
}

/// The commit identity pinned in a repo's *local* git config (`user.name` /
/// `user.email`). `None` from the read side means nothing is pinned locally and
/// the repo defers to global git config.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoIdentity {
    pub name: String,
    pub email: String,
    /// `user.signingkey` pinned locally — a GPG key id or an SSH key path /
    /// literal. The passphrase / private key never lives here: only the
    /// reference, unlocked at use time by ssh-agent / gpg-agent / the OS
    /// keychain. Omitted from JSON when unset.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub signing_key: Option<String>,
    /// `gpg.format` — "openpgp" or "ssh" — pinned locally, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gpg_format: Option<String>,
    /// `commit.gpgsign` pinned locally, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gpg_sign: Option<bool>,
    /// `tag.gpgsign` pinned locally, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tag_gpg_sign: Option<bool>,
}

/// The repo-identity snapshot a commit-creating write was composed against —
/// crosses IPC in place of the former `identity` + `identityCaptured` pair, so
/// "did not read the identity" (NotCaptured) and "read it; the repo had none"
/// (CapturedNone) are distinct variants rather than a representable-invalid
/// `captured: false` + `identity: Some(card)` combination. The per-commit
/// author pin (`name`/`email`) is a separate, independent argument.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum CapturedIdentity {
    /// The composer had not read the repo identity when the write was queued.
    NotCaptured,
    /// The repo had no identity card when the write was composed — "this
    /// computer". A card landing afterwards still fails closed.
    CapturedNone,
    /// The repo had this card. Any field changing before the write runs fails
    /// closed.
    Card { identity: RepoIdentity },
}

/// A signing key the user already has, offered by the profile editor's key
/// picker. References only — a full GPG fingerprint or an SSH public-key path —
/// never private key material or a passphrase.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SigningKey {
    /// The value written to `user.signingkey`: a full GPG fingerprint, or an SSH
    /// public-key path.
    pub value: String,
    /// Human-readable label — the GPG uid, or the SSH key type + comment.
    pub label: String,
    /// `gpg.format` for this key: "openpgp" or "ssh".
    pub format: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn captured_identity_deserializes_the_wire_shapes() {
        // The inbound IPC payload replacing the former identity +
        // identityCaptured pair; each variant's exact JSON is pinned so the
        // frontend helper and this enum cannot drift apart.
        assert_eq!(
            serde_json::from_value::<CapturedIdentity>(serde_json::json!({"mode": "notCaptured"}))
                .unwrap(),
            CapturedIdentity::NotCaptured
        );
        assert_eq!(
            serde_json::from_value::<CapturedIdentity>(serde_json::json!({"mode": "capturedNone"}))
                .unwrap(),
            CapturedIdentity::CapturedNone
        );
        assert_eq!(
            serde_json::from_value::<CapturedIdentity>(serde_json::json!({
                "mode": "card",
                "identity": {"name": "Ada", "email": "ada@example.test"}
            }))
            .unwrap(),
            CapturedIdentity::Card {
                identity: RepoIdentity {
                    name: "Ada".to_string(),
                    email: "ada@example.test".to_string(),
                    signing_key: None,
                    gpg_format: None,
                    gpg_sign: None,
                    tag_gpg_sign: None,
                }
            }
        );
    }

    #[test]
    fn captured_identity_rejects_the_legacy_flat_shape() {
        // The old wire sent bare identity/identityCaptured keys — including
        // the contradictory "not captured" + card combination that routed
        // through the weaker stale-card guard. Without a `mode` tag those
        // payloads now fail to deserialize instead of silently degrading.
        assert!(
            serde_json::from_value::<CapturedIdentity>(serde_json::json!({
                "identity": {"name": "Ada", "email": "ada@example.test"},
                "identityCaptured": false
            }))
            .is_err()
        );
        assert!(
            serde_json::from_value::<CapturedIdentity>(serde_json::json!({
                "identity": null,
                "identityCaptured": true
            }))
            .is_err()
        );
    }
}
