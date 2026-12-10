//! Renaming a stash by rewriting its commit subject, storing the new entry,
//! and dropping the old entry by oid.

use super::cli::{run_git, run_git_env_stdout, run_git_stdout_raw};
use super::operands::short_oid;
use super::stashes::{lock_stash_writes, stash_ref_for_oid};
use super::worktrees::drop_stash_by_oid;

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

/// Rename the stash identified by `oid` to `message`.
///
/// Rewrites the stash commit with the same tree, parents (including any
/// untracked-files third parent), author/committer identities, and timestamps
/// so its content, base commit, and graph time slot stay identical. The new
/// entry is stored via `git stash store -m` before the old entry is dropped so
/// a failure at any step never loses the stash.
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

    let new_oid = rewrite_stash_commit(repo, &meta, &new_subject)?;
    run_git(repo, &["stash", "store", "-m", &new_subject, &new_oid])?;
    drop_stash_by_oid(repo, oid).map_err(|err| {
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

fn rewrite_stash_commit(
    repo: &str,
    meta: &StashCommitMeta,
    subject: &str,
) -> Result<String, String> {
    let mut args: Vec<&str> = vec!["commit-tree", "--no-gpg-sign", &meta.tree];
    for parent in &meta.parents {
        args.push("-p");
        args.push(parent);
    }
    args.extend(["-m", subject]);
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
