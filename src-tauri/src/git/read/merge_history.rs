//! Bounded libgit2 reader for the current branch's local merge history.
//!
//! Reads `refs/heads/<branch>`'s reflog in-process (matching `graph/stashes.rs`)
//! so GitLane avoids spawning a `git` subprocess on every refresh and has direct
//! access to both `id_old()` and `id_new()` for every entry. Cursor positions
//! (`back_index`, `forward_index`) are derived purely from `HEAD` and ODB
//! availability — no app-managed undo state is stored.

use std::collections::HashSet;

use git2::{ErrorCode, Oid, Repository};

use crate::git::types::{MergeHistory, MergeHistoryStep, MergeStepKind, MergeStepStatus};

/// Default number of local merge steps returned to the toolbar popover.
pub const DEFAULT_MERGE_HISTORY_LIMIT: usize = 120;

/// Hard upper bound on caller-supplied merge history limits.
pub const MAX_MERGE_HISTORY_LIMIT: usize = 500;

/// Maximum raw reflog entries inspected per call so commit-heavy branches with
/// few merges cannot stall the blocking worker pool.
pub const MAX_MERGE_REFLOG_SCAN: usize = 2_000;

fn short_oid(oid: &str) -> String {
    oid.chars().take(7).collect()
}

fn is_full_hex_oid(s: &str) -> bool {
    (s.len() == 40 || s.len() == 64) && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn empty_history(branch: Option<String>, head_oid: Option<String>) -> MergeHistory {
    MergeHistory {
        branch,
        head_oid,
        steps: Vec::new(),
        back_index: None,
        forward_index: None,
        forward_blocked_by_gc: false,
        back_requires_confirm: false,
        truncated: false,
    }
}

/// Extract a readable source label from a `commit (merge): ...` subject.
fn parse_commit_merge_source(subject: &str) -> String {
    let trimmed = subject.trim();
    for prefix in [
        "Merge remote-tracking branch '",
        "Merge branch '",
        "Merge tag '",
        "Merge commit '",
    ] {
        if let Some(rest) = trimmed.strip_prefix(prefix)
            && let Some((name, _)) = rest.split_once('\'')
            && !name.is_empty()
        {
            return if is_full_hex_oid(name) {
                short_oid(name)
            } else {
                name.to_string()
            };
        }
    }
    if trimmed.is_empty() {
        "merge".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Classify a reflog message as a local merge step, returning `(source, kind)`.
/// `pull ...` and `reset: ...` entries are deliberately ignored.
fn parse_merge_message(
    repo: &Repository,
    message: &str,
    after_oid: Oid,
) -> Option<(String, MergeStepKind)> {
    let line = message.lines().next().unwrap_or("").trim();
    if let Some(rest) = line.strip_prefix("merge ") {
        let (raw_source, suffix) = rest.split_once(": ")?;
        let raw_source = raw_source.trim();
        let suffix = suffix.trim();
        if raw_source.is_empty() || suffix.is_empty() {
            return None;
        }
        let kind = if suffix.starts_with("Fast-forward") {
            MergeStepKind::FastForward
        } else if suffix.starts_with("Merge made by ") {
            MergeStepKind::MergeCommit
        } else {
            // Localized terminal `git merge` suffix: fall back to parent count
            // when the commit object is still readable, else skip unknown lines.
            let commit = repo.find_commit(after_oid).ok()?;
            if commit.parent_count() >= 2 {
                MergeStepKind::MergeCommit
            } else {
                MergeStepKind::FastForward
            }
        };
        let source = if is_full_hex_oid(raw_source) {
            short_oid(raw_source)
        } else {
            raw_source.to_string()
        };
        return Some((source, kind));
    }

    if let Some(subject) = line.strip_prefix("commit (merge): ") {
        return Some((
            parse_commit_merge_source(subject),
            MergeStepKind::MergeCommit,
        ));
    }

    None
}

/// The `candidates` (newest-first) that equal `head` or are its ancestors.
///
/// One walk from `head`, bounded below by a common ancestor of every candidate,
/// instead of one ancestry search per candidate: a refresh waits on this read.
fn reachable_from_head(
    repo: &Repository,
    head: Oid,
    candidates: &[Oid],
) -> Result<HashSet<Oid>, git2::Error> {
    let mut base = Some(head);
    for candidate in candidates {
        base = match base.map(|base| repo.merge_base(base, *candidate)) {
            Some(Ok(oid)) => Some(oid),
            // Unrelated histories share no base, so the walk runs to the roots.
            Some(Err(err)) if err.code() == ErrorCode::NotFound => None,
            Some(Err(err)) => return Err(err),
            None => None,
        };
    }

    let wanted: HashSet<Oid> = candidates.iter().copied().collect();
    let mut reachable = HashSet::new();
    let mut walk = repo.revwalk()?;
    walk.push(head)?;
    if let Some(base) = base {
        // Every candidate descends from `base`, so hiding it can only drop
        // `base` itself.
        walk.hide(base)?;
        reachable.insert(base);
    }
    for oid in walk {
        let oid = oid?;
        if wanted.contains(&oid) {
            reachable.insert(oid);
            if reachable.is_superset(&wanted) {
                break;
            }
        }
    }
    Ok(reachable)
}

/// Read the current branch's local merge history from its reflog and compute the
/// `HEAD`-derived Back/Forward cursor.
pub fn list_merge_history(path: &str, limit: usize) -> Result<MergeHistory, git2::Error> {
    let repo = super::repo::open(path)?;
    let head = match repo.head() {
        Ok(head) => head,
        Err(err) if err.code() == ErrorCode::UnbornBranch || err.code() == ErrorCode::NotFound => {
            return Ok(empty_history(None, None));
        }
        Err(err) => return Err(err),
    };

    let head_oid = head.target();
    let Some(head_oid) = head_oid else {
        return Ok(empty_history(None, None));
    };
    let head_oid_str = head_oid.to_string();

    let Some(branch) = head
        .name()
        .ok()
        .and_then(|name| name.strip_prefix("refs/heads/"))
        .filter(|name| !name.is_empty())
        .map(str::to_string)
    else {
        return Ok(empty_history(None, Some(head_oid_str)));
    };

    let ref_name = format!("refs/heads/{branch}");
    let reflog = match repo.reflog(&ref_name) {
        Ok(reflog) => reflog,
        Err(err) if err.code() == ErrorCode::NotFound => {
            return Ok(empty_history(Some(branch), Some(head_oid_str)));
        }
        Err(err) => return Err(err),
    };

    let cap = limit.clamp(1, MAX_MERGE_HISTORY_LIMIT);
    let mut steps: Vec<MergeHistoryStep> = Vec::new();
    let mut after_oids = Vec::new();
    let mut truncated = false;
    let total_entries = reflog.len();

    for (scanned, entry) in reflog.iter().enumerate() {
        if scanned >= MAX_MERGE_REFLOG_SCAN {
            truncated = true;
            break;
        }
        if steps.len() >= cap {
            truncated = scanned < total_entries;
            break;
        }

        let before_oid = entry.id_old();
        let after_oid = entry.id_new();
        if before_oid.is_zero() || after_oid.is_zero() || before_oid == after_oid {
            continue;
        }
        let Ok(Some(message)) = entry.message() else {
            continue;
        };
        let Some((source, kind)) = parse_merge_message(&repo, message, after_oid) else {
            continue;
        };

        let before_available = repo.find_commit(before_oid).is_ok();
        let after_available = repo.find_commit(after_oid).is_ok();
        if after_available {
            after_oids.push(after_oid);
        }

        let before_str = before_oid.to_string();
        let after_str = after_oid.to_string();
        steps.push(MergeHistoryStep {
            before_short: short_oid(&before_str),
            after_short: short_oid(&after_str),
            before_oid: before_str,
            after_oid: after_str,
            source,
            kind,
            status: MergeStepStatus::Undone,
            timestamp: entry.committer().when().seconds(),
            before_available,
            after_available,
        });
    }

    let reachable: HashSet<String> = reachable_from_head(&repo, head_oid, &after_oids)?
        .iter()
        .map(Oid::to_string)
        .collect();
    for step in &mut steps {
        if reachable.contains(&step.after_oid) {
            step.status = MergeStepStatus::Active;
        }
    }

    // The step HEAD sits on wins over a newer entry for an older merge: redoing a
    // merge writes no `merge` entry, so reflog order alone can skip past it.
    let can_undo =
        |step: &MergeHistoryStep| step.status == MergeStepStatus::Active && step.before_available;
    let back_index = steps
        .iter()
        .position(|step| can_undo(step) && step.after_oid == head_oid_str)
        .or_else(|| steps.iter().position(can_undo));
    let back_requires_confirm =
        back_index.is_some_and(|index| steps[index].after_oid != head_oid_str);
    let forward_index = steps
        .iter()
        .position(|step| step.before_oid == head_oid_str && step.after_available);
    let forward_blocked_by_gc = forward_index.is_none()
        && steps
            .iter()
            .any(|step| step.before_oid == head_oid_str && !step.after_available);

    Ok(MergeHistory {
        branch: Some(branch),
        head_oid: Some(head_oid_str),
        steps,
        back_index,
        forward_index,
        forward_blocked_by_gc,
        back_requires_confirm,
        truncated,
    })
}
