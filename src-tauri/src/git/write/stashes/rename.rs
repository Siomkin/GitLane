//! Renaming a stash by rewriting its commit subject, storing the new entry,
//! and atomically dropping the old entry by oid from the stash reflog.

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use super::super::cli::{run_git, run_git_env_stdout, run_git_stdout, run_git_stdout_raw};
use super::super::operands::short_oid;
use super::by_oid::drop_stash_by_oid;
use super::{lock_stash_writes, stash_ref_for_oid};

static STASH_RENAME_SEQUENCE: AtomicU64 = AtomicU64::new(0);

struct StashCommitMeta {
    tree: String,
    parents: Vec<String>,
    author_name: String,
    author_email: String,
    author_date: String,
    committer_name: String,
    committer_email: String,
    committer_date: String,
    subject: String,
}

/// RAII guard for a Git lockfile (`<path>.lock`). Removes the lockfile on drop
/// unless [`LockFileGuard::disarm`] is called after an atomic rename.
struct LockFileGuard {
    path: PathBuf,
    armed: bool,
}

impl LockFileGuard {
    fn acquire(path: PathBuf) -> Result<(Self, File), String> {
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map_err(|err| format!("Unable to create '{}': {err}", path.display()))?;
        Ok((Self { path, armed: true }, file))
    }

    fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for LockFileGuard {
    fn drop(&mut self) {
        if self.armed {
            let _ = fs::remove_file(&self.path);
        }
    }
}

/// Rename the stash identified by `oid` to `message`.
///
/// Rewrites the stash commit with the same tree, parents (including any
/// untracked-files third parent), author/committer identities, and timestamps
/// so its content, base commit, and graph time slot stay identical. The new
/// entry is stored via `git stash store -m` (guaranteed distinct from the
/// current `refs/stash` tip so Git always appends a new reflog entry) before
/// the old entry is atomically removed from `logs/refs/stash` under Git's own
/// `refs/stash.lock` + `logs/refs/stash.lock`. Reftable repositories have no such
/// file, so there `git stash drop` removes it.
pub fn stash_rename(repo: &str, oid: &str, message: &str) -> Result<String, String> {
    let name = normalise_name(message);
    if name.is_empty() {
        return Err("Stash name cannot be empty.".to_string());
    }

    let _guard = lock_stash_writes(repo)?;
    let _stash_ref = stash_ref_for_oid(repo, oid)?;

    let meta = read_stash_meta(repo, oid)?;
    let new_subject = build_stash_subject(&meta.subject, &name);
    if new_subject == meta.subject {
        return Ok(new_subject);
    }

    let count_before = stash_reflog_count(repo)?;

    let new_oid = create_distinct_stash_commit(repo, &meta, &new_subject, oid)?;
    run_git(repo, &["stash", "store", "-m", &new_subject, &new_oid])?;

    let count_after = stash_reflog_count(repo)?;
    if count_after <= count_before {
        return Err(
            "Git did not record a new stash entry for the rename; the original stash was kept."
                .to_string(),
        );
    }

    let common_dir = PathBuf::from(
        run_git_stdout(
            repo,
            &["rev-parse", "--path-format=absolute", "--git-common-dir"],
        )?
        .trim(),
    );
    let dropped = if common_dir.join("reftable").is_dir() {
        // Never drop the original unless its replacement is still listed.
        stash_ref_for_oid(repo, &new_oid).and_then(|_| drop_stash_by_oid(repo, oid))
    } else {
        drop_stash_entry_atomically(&common_dir, oid, &new_oid)
    };
    dropped.map_err(|err| {
        format!(
            "Saved the renamed stash, but could not drop the previous entry (you may see a duplicate): {err}"
        )
    })?;

    Ok(new_subject)
}

fn normalise_name(raw: &str) -> String {
    raw.replace("\r\n", " ")
        .replace(['\r', '\n'], " ")
        .trim()
        .to_string()
}

fn extract_stash_branch(subject: &str) -> Option<&str> {
    let rest = subject
        .strip_prefix("WIP on ")
        .or_else(|| subject.strip_prefix("On "))?;
    let (branch, _) = rest.split_once(": ")?;
    if branch.is_empty() {
        None
    } else {
        Some(branch)
    }
}

fn build_stash_subject(old_subject: &str, name: &str) -> String {
    match extract_stash_branch(old_subject) {
        Some(branch) => format!("On {branch}: {name}"),
        None => name.to_string(),
    }
}

fn stash_reflog_count(repo: &str) -> Result<usize, String> {
    let raw = run_git_stdout(repo, &["stash", "list", "--format=%H"])?;
    Ok(raw.lines().filter(|line| !line.trim().is_empty()).count())
}

fn read_stash_meta(repo: &str, oid: &str) -> Result<StashCommitMeta, String> {
    let bytes = run_git_stdout_raw(
        repo,
        &[
            "log",
            "-1",
            "--format=%T%x00%P%x00%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI%x00%s",
            oid,
        ],
    )?;
    let raw = String::from_utf8(bytes).map_err(|_| {
        format!(
            "Can't rename stash {}: its metadata is not valid UTF-8.",
            short_oid(oid)
        )
    })?;
    let fields: Vec<&str> = raw.splitn(9, '\0').collect();
    let [
        tree,
        parents_raw,
        author_name,
        author_email,
        author_date,
        committer_name,
        committer_email,
        committer_date,
        subject,
    ] = fields[..]
    else {
        return Err(format!(
            "Could not read metadata for stash {}.",
            short_oid(oid)
        ));
    };
    let parents = parents_raw
        .split_whitespace()
        .map(str::to_string)
        .collect::<Vec<_>>();
    Ok(StashCommitMeta {
        tree: tree.to_string(),
        parents,
        author_name: author_name.to_string(),
        author_email: author_email.to_string(),
        author_date: author_date.to_string(),
        committer_name: committer_name.to_string(),
        committer_email: committer_email.to_string(),
        committer_date: committer_date.to_string(),
        subject: subject.trim_end_matches(['\r', '\n']).to_string(),
    })
}

/// Build the rewritten stash commit with a per-attempt unique body trailer
/// (`Renamed-from: <oid> [<pid>-<nanos>-<seq>]`). Keeping the disambiguator in
/// the commit body leaves `%s`, `%T`, `%P`, `%ct`, and authorship untouched
/// while guaranteeing that concurrent renames across processes cannot produce
/// duplicate stash OIDs in the reflog.
fn create_distinct_stash_commit(
    repo: &str,
    meta: &StashCommitMeta,
    subject: &str,
    source_oid: &str,
) -> Result<String, String> {
    let seq = STASH_RENAME_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let message = format!(
        "{subject}\n\nRenamed-from: {source_oid} [{}-{nanos}-{seq}]",
        std::process::id()
    );
    rewrite_stash_commit(repo, meta, &message)
}

fn rewrite_stash_commit(
    repo: &str,
    meta: &StashCommitMeta,
    message: &str,
) -> Result<String, String> {
    let mut args: Vec<&str> = vec!["commit-tree", "--no-gpg-sign", &meta.tree];
    for parent in &meta.parents {
        args.push("-p");
        args.push(parent);
    }
    args.extend(["-m", message]);
    let envs = [
        ("GIT_AUTHOR_NAME", meta.author_name.as_str()),
        ("GIT_AUTHOR_EMAIL", meta.author_email.as_str()),
        ("GIT_AUTHOR_DATE", meta.author_date.as_str()),
        ("GIT_COMMITTER_NAME", meta.committer_name.as_str()),
        ("GIT_COMMITTER_EMAIL", meta.committer_email.as_str()),
        ("GIT_COMMITTER_DATE", meta.committer_date.as_str()),
    ];
    let oid = run_git_env_stdout(repo, &args, &envs)?.trim().to_string();
    if oid.is_empty() {
        return Err("git commit-tree returned no commit.".to_string());
    }
    Ok(oid)
}

/// Atomically remove the reflog entry whose new-oid equals `target_oid` from
/// `<common_dir>/logs/refs/stash` while holding both `refs/stash.lock` and
/// `logs/refs/stash.lock`. Verifies under the same lock that `replacement_oid`
/// is still present in the reflog so a concurrent external drop of the
/// replacement can never leave us deleting the only remaining copy.
pub(in crate::git::write) fn drop_stash_entry_atomically(
    common_dir: &Path,
    target_oid: &str,
    replacement_oid: &str,
) -> Result<(), String> {
    let log_path = common_dir.join("logs").join("refs").join("stash");
    if !log_path.is_file() {
        return Err(
            "stash reflog file is unavailable for atomic deletion on this ref backend".to_string(),
        );
    }

    let ref_lock_path = common_dir.join("refs").join("stash.lock");
    let (_ref_lock, _ref_file) = LockFileGuard::acquire(ref_lock_path)?;

    let log_lock_path = common_dir.join("logs").join("refs").join("stash.lock");
    let (mut log_lock, mut log_file) = LockFileGuard::acquire(log_lock_path.clone())?;

    let existing_permissions = fs::metadata(&log_path)
        .map_err(|err| {
            format!(
                "Could not read stash reflog metadata '{}': {err}",
                log_path.display()
            )
        })?
        .permissions();
    let raw = fs::read(&log_path).map_err(|err| {
        format!(
            "Could not read stash reflog '{}': {err}",
            log_path.display()
        )
    })?;
    let mut lines: Vec<Vec<u8>> = raw
        .split_inclusive(|&b| b == b'\n')
        .map(|slice| slice.to_vec())
        .collect();

    let replacement_bytes = replacement_oid.as_bytes();
    let replacement_matches = lines
        .iter()
        .filter(|line| reflog_new_oid(line) == Some(replacement_bytes))
        .count();
    if replacement_matches == 0 {
        return Err(
            "the renamed stash entry is no longer in the reflog; kept the original stash"
                .to_string(),
        );
    }
    if replacement_matches > 1 {
        return Err(
            "the renamed stash entry is duplicated in the reflog; kept the original stash"
                .to_string(),
        );
    }

    let target_bytes = target_oid.as_bytes();
    let Some(idx) = lines
        .iter()
        .rposition(|line| reflog_new_oid(line) == Some(target_bytes))
    else {
        // Already dropped externally before we acquired the lock.
        return Ok(());
    };

    // Because the newly stored commit is at the tip, `target_oid` must not be
    // the newest entry; refusing here avoids desynchronising `refs/stash`.
    if idx + 1 >= lines.len() {
        return Err("original stash is unexpectedly at the tip of refs/stash".to_string());
    }

    let removed_old_oid = reflog_old_oid(&lines[idx])
        .ok_or_else(|| "Malformed stash reflog entry.".to_string())?
        .to_vec();
    let next_rest = reflog_after_old_oid(&lines[idx + 1])
        .ok_or_else(|| "Malformed stash reflog entry.".to_string())?
        .to_vec();

    let mut rewritten_next = Vec::with_capacity(removed_old_oid.len() + next_rest.len());
    rewritten_next.extend_from_slice(&removed_old_oid);
    rewritten_next.extend_from_slice(&next_rest);
    lines[idx + 1] = rewritten_next;
    lines.remove(idx);

    for line in &lines {
        log_file
            .write_all(line)
            .map_err(|err| format!("Could not write stash reflog lock: {err}"))?;
    }
    log_file
        .sync_all()
        .map_err(|err| format!("Could not sync stash reflog lock: {err}"))?;
    log_file
        .set_permissions(existing_permissions)
        .map_err(|err| format!("Could not preserve stash reflog permissions: {err}"))?;
    drop(log_file);

    fs::rename(&log_lock_path, &log_path)
        .map_err(|err| format!("Could not commit stash reflog update: {err}"))?;
    log_lock.disarm();

    Ok(())
}

fn reflog_old_oid(line: &[u8]) -> Option<&[u8]> {
    let first_space = line.iter().position(|&b| b == b' ')?;
    Some(&line[..first_space])
}

fn reflog_after_old_oid(line: &[u8]) -> Option<&[u8]> {
    let first_space = line.iter().position(|&b| b == b' ')?;
    Some(&line[first_space..])
}

fn reflog_new_oid(line: &[u8]) -> Option<&[u8]> {
    let first_space = line.iter().position(|&b| b == b' ')?;
    let after_first = &line[first_space + 1..];
    let second_space = after_first.iter().position(|&b| b == b' ')?;
    Some(&after_first[..second_space])
}
