//! Small ref reads the previews share.

use super::super::cli::{run_git, run_git_allow_exit_codes};
use super::super::operands::ensure_operand;

/// Push a labelled list as a header line plus one line per item. The confirm
/// dialog renders every detail/warning entry on its own line, so joining a file
/// or commit list into one entry produced an unreadable wrapped paragraph.
pub(in crate::git::write) fn push_list(lines: &mut Vec<String>, label: &str, items: &[String]) {
    lines.push(format!("{label}:"));
    lines.extend(items.iter().cloned());
}

pub(super) fn rev_parse_optional(repo: &str, revision: &str) -> Result<Option<String>, String> {
    ensure_operand(revision)?;
    let oid =
        run_git_allow_exit_codes(repo, &["rev-parse", "--verify", "--quiet", revision], &[1])?
            .trim()
            .to_string();
    Ok((!oid.is_empty()).then_some(oid))
}

pub(super) fn rev_parse_short(repo: &str, rev: &str) -> Option<String> {
    ensure_operand(rev).ok()?;
    run_git(repo, &["rev-parse", "--short", rev])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// The commits in `range` for a preview list: the first 8, then how many more.
/// Reads the whole range, so a long list never passes for a complete one.
pub(super) fn limited_commits(repo: &str, range: &str) -> Vec<String> {
    let log = run_git(repo, &["log", "--oneline", "--no-decorate", range]).unwrap_or_default();
    limited_lines(&log, 8)
}

pub(super) fn limited_lines(raw: &str, limit: usize) -> Vec<String> {
    let mut lines: Vec<String> = raw
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| line.trim().to_string())
        .collect();
    if lines.len() > limit {
        let more = lines.len() - limit;
        lines.truncate(limit);
        lines.push(format!("… and {more} more"));
    }
    lines
}
