//! Safe argv tokenization and placeholder substitution for editor templates.
//!
//! Templates are tokenized via `shell_words::split` *before* `{file}`,
//! `{repo}`, and `{line}` are substituted, so repository-controlled filenames
//! containing spaces, quotes, leading dashes, or shell metacharacters stay
//! single literal argv elements and never reach a shell.

use crate::shell;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExpandedCommand {
    pub env: Vec<(String, String)>,
    pub program: String,
    pub args: Vec<String>,
}

const STANDALONE_LINE_FLAGS: &[&str] = &["--line", "-l", "--goto", "-g"];

/// Parse `command_template` and expand `{file}`, `{repo}`, and optional
/// `{line}` per argument token.
pub fn expand(
    command_template: &str,
    file: &Path,
    repo: &Path,
    line: Option<u32>,
) -> Result<ExpandedCommand, String> {
    let tokens = shell_words::split(command_template).map_err(|_| {
        format!("Invalid editor command template (unbalanced quotes): {command_template}")
    })?;
    if tokens.is_empty() {
        return Err("Editor command template is empty.".to_string());
    }

    let file_str = file.to_string_lossy();
    let repo_str = repo.to_string_lossy();
    let (env, mut rest) = split_env_prefix(tokens, &file_str, &repo_str, line);
    if rest.is_empty() {
        return Err("Editor command template has no executable.".to_string());
    }
    let program = rest.remove(0);
    let has_file_placeholder = rest.iter().any(|token| token.contains("{file}"));

    let mut args = Vec::with_capacity(rest.len() + 1);
    let mut prev_raw: Option<&str> = None;

    for token in &rest {
        if let Some(line_num) = line {
            let line_str = line_num.to_string();
            args.push(substitute_single_pass(
                token,
                &file_str,
                &repo_str,
                Some(&line_str),
            ));
            prev_raw = Some(token.as_str());
            continue;
        }

        if is_standalone_line_token(token) {
            if token == "{line}"
                && let Some(prev) = prev_raw
                && STANDALONE_LINE_FLAGS.contains(&prev)
            {
                args.pop();
            }
            prev_raw = Some(token.as_str());
            continue;
        }

        let cleaned = strip_attached_line(token);
        let substituted = substitute_single_pass(&cleaned, &file_str, &repo_str, None);
        if !substituted.is_empty() {
            args.push(substituted);
        }
        prev_raw = Some(token.as_str());
    }

    if !has_file_placeholder {
        args.push(file_str.into_owned());
    }

    Ok(ExpandedCommand { env, program, args })
}

fn split_env_prefix(
    mut tokens: Vec<String>,
    file_str: &str,
    repo_str: &str,
    line: Option<u32>,
) -> (Vec<(String, String)>, Vec<String>) {
    let program_at = tokens
        .iter()
        .position(|token| !shell::is_env_assignment(token))
        .unwrap_or(tokens.len());
    let rest = tokens.split_off(program_at);
    let line_str = line.map(|n| n.to_string());
    let env = tokens
        .into_iter()
        .filter_map(|token| {
            let (name, value) = token.split_once('=')?;
            let value = substitute_single_pass(value, file_str, repo_str, line_str.as_deref());
            Some((name.to_owned(), value))
        })
        .collect();
    (env, rest)
}

fn is_standalone_line_token(token: &str) -> bool {
    matches!(
        token,
        "{line}" | "+{line}" | ":{line}" | "--line={line}" | "-l={line}"
    )
}

fn strip_attached_line(token: &str) -> String {
    if !token.contains("{line}") {
        return token.to_owned();
    }
    token
        .replace(":{line}", "")
        .replace("+{line}", "")
        .replace("{line}", "")
}

/// Substitute `{file}`, `{repo}`, and `{line}` in a single left-to-right pass
/// so a filename containing literal `{repo}` or `{line}` cannot be re-expanded.
fn substitute_single_pass(
    token: &str,
    file_str: &str,
    repo_str: &str,
    line_str: Option<&str>,
) -> String {
    let mut out = String::with_capacity(token.len());
    let mut rest = token;
    while !rest.is_empty() {
        if let Some(after) = rest.strip_prefix("{file}") {
            out.push_str(file_str);
            rest = after;
        } else if let Some(after) = rest.strip_prefix("{repo}") {
            out.push_str(repo_str);
            rest = after;
        } else if let Some(line_val) = line_str
            && let Some(after) = rest.strip_prefix("{line}")
        {
            out.push_str(line_val);
            rest = after;
        } else if let Some(ch) = rest.chars().next() {
            out.push(ch);
            rest = &rest[ch.len_utf8()..];
        }
    }
    out
}
