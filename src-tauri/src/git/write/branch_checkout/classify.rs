//! Classification and trackability checks for remote-branch checkout.

use super::super::branches::resolve_rev;
use super::super::cli::{finish, git_command, launch_error, run_git_stdout};

pub(super) enum RemoteCheckoutUpdate {
    /// Equal tips, or the local branch is ahead: nothing to move.
    UpToDate,
    /// The local tip is an ancestor of the remote tip.
    FastForward {
        local_oid: String,
        target_oid: String,
    },
    AlignEquivalentSibling {
        local_oid: String,
        target_oid: String,
    },
}

impl RemoteCheckoutUpdate {
    /// The remote oid a move would verify, if this update moves anything.
    pub(super) fn target_oid(&self) -> Option<&str> {
        match self {
            Self::UpToDate => None,
            Self::FastForward { target_oid, .. }
            | Self::AlignEquivalentSibling { target_oid, .. } => Some(target_oid),
        }
    }
}

/// Whether any configured Git remote has a fetch refspec mapping `remote_ref`
/// (and no negative fetch refspec on that remote excludes its upstream source).
/// `git switch --track` fails when this is false (e.g. `git-svn` refs without
/// `[remote "<name>"]`, unmapped single-segment refs, or narrow/excluded fetch
/// refspecs), so callers fall back to `--no-track`.
pub(super) fn remote_ref_is_trackable(repo: &str, remote_ref: &str) -> bool {
    let Ok(repo) = crate::git::read::open(repo) else {
        return false;
    };
    let Ok(remotes) = repo.remotes() else {
        return false;
    };
    remotes.iter().any(|name| {
        let Ok(Some(name)) = name else {
            return false;
        };
        let Ok(remote) = repo.find_remote(name) else {
            return false;
        };
        let fetch_specs: Vec<_> = remote
            .refspecs()
            .filter(|spec| spec.direction() == git2::Direction::Fetch)
            .collect();
        let is_excluded = |src_ref: &str| {
            fetch_specs.iter().any(|spec| {
                spec.str()
                    .is_ok_and(|raw| negative_refspec_matches(raw, src_ref))
            })
        };
        fetch_specs.iter().any(|spec| {
            if spec.str().is_ok_and(|raw| raw.starts_with('^')) || !spec.dst_matches(remote_ref) {
                return false;
            }
            spec.rtransform(remote_ref)
                .ok()
                .and_then(|buf| buf.as_str().ok().map(str::to_string))
                .is_some_and(|matched_src| !is_excluded(&matched_src))
        })
    })
}

/// Match a negative fetch refspec (`^<pattern>`) against an upstream source ref,
/// stripping the leading caret while preserving Git's single-`*` wildcard rule.
fn negative_refspec_matches(raw: &str, src_ref: &str) -> bool {
    let Some(pattern) = raw.strip_prefix('^') else {
        return false;
    };
    if let Some((prefix, suffix)) = pattern.split_once('*') {
        src_ref.len() >= prefix.len() + suffix.len()
            && src_ref.starts_with(prefix)
            && src_ref.ends_with(suffix)
    } else {
        src_ref == pattern
    }
}

/// Classify the safe updates before checkout changes HEAD. Besides ordinary
/// ancestry, two sibling commits with the same parents and tree are equivalent:
/// GitHub squash-merging a one-commit branch commonly rewrites only its commit
/// message and metadata. All other divergence remains a hard stop.
pub(super) fn classify_remote_checkout(
    repo: &str,
    local_ref: &str,
    target: &str,
) -> Result<RemoteCheckoutUpdate, String> {
    let local_oid = resolve_rev(repo, local_ref)?;
    let target_oid = resolve_rev(repo, target)?;
    if local_oid == target_oid {
        return Ok(RemoteCheckoutUpdate::UpToDate);
    }
    if let Some(merge_base) = find_merge_base(repo, local_ref, target)? {
        // Either ancestry direction is safe for checkout: local-behind moves
        // forward, while local-ahead stays where it is.
        if merge_base == target_oid {
            return Ok(RemoteCheckoutUpdate::UpToDate);
        }
        if merge_base == local_oid {
            return Ok(RemoteCheckoutUpdate::FastForward {
                local_oid,
                target_oid,
            });
        }
    }

    let local_parents = commit_parents(repo, &local_oid)?;
    let target_parents = commit_parents(repo, &target_oid)?;
    let local_tree = resolve_rev(repo, &format!("{local_oid}^{{tree}}"))?;
    let target_tree = resolve_rev(repo, &format!("{target_oid}^{{tree}}"))?;
    if local_parents == target_parents && local_tree == target_tree {
        return Ok(RemoteCheckoutUpdate::AlignEquivalentSibling {
            local_oid,
            target_oid,
        });
    }

    Err(format!(
        "Cannot update {local_ref} from {target}: the local and remote branches have diverged."
    ))
}

/// Resolve the merge base between two commits. `git merge-base` exits `1` with
/// empty stderr when the commits share no common ancestor (unrelated histories);
/// treat that as `Ok(None)` so classification can still check equivalent root
/// commits or report divergence cleanly instead of surfacing a raw git error.
fn find_merge_base(repo: &str, left: &str, right: &str) -> Result<Option<String>, String> {
    let args = ["merge-base", left, right];
    let output = git_command(repo)?
        .args(args)
        .stdin(std::process::Stdio::null())
        .output()
        .map_err(launch_error)?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if output.status.code() == Some(1) && stderr.trim().is_empty() {
        return Ok(None);
    }
    let combined = finish(output.status, &stdout, &stderr, &args)?;
    let oid = combined.lines().next().unwrap_or("").trim().to_string();
    Ok((!oid.is_empty()).then_some(oid))
}

/// Read the raw `parent` headers of `oid` directly from the commit object
/// (bypassing `.git/shallow` and graft rewriting, which make `git rev-list
/// --parents` report shallow boundary commits as parentless roots).
fn commit_parents(repo: &str, oid: &str) -> Result<Vec<String>, String> {
    let raw = run_git_stdout(repo, &["cat-file", "commit", oid])?;
    let mut parents = Vec::new();
    for line in raw.lines() {
        if line.is_empty() {
            break;
        }
        if let Some(parent) = line.strip_prefix("parent ") {
            parents.push(parent.trim().to_string());
        }
    }
    Ok(parents)
}
