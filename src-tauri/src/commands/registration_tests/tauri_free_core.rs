//! `git/` never touches the Tauri runtime (architecture-rules-rust.md §4). The
//! command layer adapts: it resolves app-data paths and turns a progress
//! callback into `crate::events::emit`. Code under `git/` that takes an
//! `AppHandle` cannot be driven by a unit test without the developer's real
//! app-data dir, which is why the OAuth orchestration went untested for so long.
//!
//! Nor does it reach up to the modules built on it: `git/` is the bottom layer.

use std::fs;
use std::path::{Path, PathBuf};

use super::src_dir;

/// Every `.rs` file under `src/git`, recursively.
fn git_sources() -> Vec<PathBuf> {
    fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(&path, out);
            } else if path.extension().is_some_and(|e| e == "rs") {
                out.push(path);
            }
        }
    }
    let mut files = Vec::new();
    walk(&src_dir().join("git"), &mut files);
    files.sort();
    files
}

/// Lines of `source` that name the Tauri runtime outside a comment. Doc and line
/// comments may mention it — several explain why the code *doesn't* use it.
fn tauri_uses(source: &str) -> Vec<(usize, String)> {
    source
        .lines()
        .enumerate()
        .filter(|(_, line)| {
            let code = line.split("//").next().unwrap_or("");
            code.contains("tauri::") || code.contains("AppHandle")
        })
        .map(|(n, line)| (n + 1, line.trim().to_string()))
        .collect()
}

#[test]
fn nothing_under_git_names_the_tauri_runtime() {
    let files = git_sources();
    assert!(
        files.len() > 100,
        "walked too few git/ sources: {}",
        files.len()
    );

    let offenders: Vec<String> = files
        .iter()
        .flat_map(|path| {
            let source = fs::read_to_string(path).unwrap();
            let rel = path.strip_prefix(src_dir()).unwrap().display().to_string();
            tauri_uses(&source)
                .into_iter()
                .map(move |(line, text)| format!("{rel}:{line}: {text}"))
        })
        .collect();

    assert!(
        offenders.is_empty(),
        "git/ must stay Tauri-free — take a `&dyn Fn` progress callback and a `&Path`, \
         and let the command in commands/ adapt the AppHandle:\n{}",
        offenders.join("\n")
    );
}

/// The crate modules above `git/`. `num`, `shell`, `secrets` and the like sit
/// below it and are fine to use.
const ABOVE_GIT: &str = "commands|events|external_editors|remote|agent|terminal|terminal_agents\
                         |acp|acp_agents|auth_providers|watcher|updater";

/// References to a module above `git/` in the production part of `source`:
/// comments are skipped, and so is everything from an inline test module on.
fn upward_references(source: &str) -> Vec<String> {
    let code: String = source
        .split("#[cfg(test)]\nmod ")
        .next()
        .unwrap_or("")
        .lines()
        .flat_map(|line| [line.split("//").next().unwrap_or(""), "\n"])
        .collect();
    regex::Regex::new(&format!(r"crate::(?:\{{[^;]*?\b)?(?:{ABOVE_GIT})\b"))
        .unwrap()
        .find_iter(&code)
        .map(|found| found.as_str().to_string())
        .collect()
}

#[test]
fn nothing_under_git_names_a_module_above_it() {
    let offenders: Vec<String> = git_sources()
        .iter()
        .filter(|path| {
            !path
                .iter()
                .any(|part| part == "tests" || part == "tests.rs")
        })
        .flat_map(|path| {
            let rel = path.strip_prefix(src_dir()).unwrap().display().to_string();
            upward_references(&fs::read_to_string(path).unwrap())
                .into_iter()
                .map(move |found| format!("{rel}: {found}"))
        })
        .collect();

    assert!(
        offenders.is_empty(),
        "git/ is the bottom layer — move the type down into it, or the call up into commands/:\n{}",
        offenders.join("\n")
    );
}

#[test]
fn the_upward_scan_sees_code_and_ignores_comments_and_tests() {
    let source = "//! Streamed through `crate::events`.\n\
                  use crate::events::Progress;\n\
                  use crate::{\n    git::types::X,\n    watcher::roots,\n};\n\
                  use crate::events_log::fine;\n\
                  #[cfg(test)]\nmod tests {\n    use crate::commands::x;\n}\n";

    let found = upward_references(source);

    assert_eq!(found.len(), 2, "{found:?}");
    assert_eq!(found[0], "crate::events");
    assert!(found[1].ends_with("watcher"), "{found:?}");
}

#[test]
fn the_scan_sees_code_and_ignores_comments() {
    let source = "//! Progress is a callback rather than an `AppHandle`.\n\
                  use tauri::AppHandle;\n\
                  fn f() {} // not tauri::AppHandle\n\
                  fn g(app: &AppHandle) {}\n";

    let lines: Vec<usize> = tauri_uses(source).into_iter().map(|(n, _)| n).collect();

    assert_eq!(lines, [2, 4]);
}
