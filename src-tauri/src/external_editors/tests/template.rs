use super::super::template::expand;
use std::path::Path;

#[test]
fn expands_file_repo_and_line_with_metacharacters_spaces_and_dashes() {
    let repo = Path::new("/tmp/my repo");
    let file = Path::new("/tmp/my repo/-leading/a&b|c$(id).txt");

    let out = expand(
        "my-ide --dir {repo} --target {file}:{line}",
        file,
        repo,
        Some(42),
    )
    .unwrap();
    assert_eq!(out.program, "my-ide");
    assert_eq!(
        out.args,
        [
            "--dir",
            "/tmp/my repo",
            "--target",
            "/tmp/my repo/-leading/a&b|c$(id).txt:42"
        ]
    );
}

#[test]
fn strips_attached_line_when_line_is_none() {
    let repo = Path::new("/repo");
    let file = Path::new("/repo/src/main.rs");

    let vscode = expand("code --goto {file}:{line}", file, repo, None).unwrap();
    assert_eq!(vscode.program, "code");
    assert_eq!(vscode.args, ["--goto", "/repo/src/main.rs"]);

    let zed = expand("zed {file}:{line}", file, repo, None).unwrap();
    assert_eq!(zed.args, ["/repo/src/main.rs"]);

    let plus = expand("subl {file}+{line}", file, repo, None).unwrap();
    assert_eq!(plus.args, ["/repo/src/main.rs"]);
}

#[test]
fn drops_standalone_line_token_and_preceding_line_flag_when_line_is_none() {
    let repo = Path::new("/repo");
    let file = Path::new("/repo/src/main.rs");

    let idea_none = expand("idea --line {line} {file}", file, repo, None).unwrap();
    assert_eq!(idea_none.args, ["/repo/src/main.rs"]);

    let idea_some = expand("idea --line {line} {file}", file, repo, Some(17)).unwrap();
    assert_eq!(idea_some.args, ["--line", "17", "/repo/src/main.rs"]);

    let goto_line = expand("ed --goto {line} {file}", file, repo, None).unwrap();
    assert_eq!(goto_line.args, ["/repo/src/main.rs"]);

    let short_flag = expand("ed -l {line} {file}", file, repo, None).unwrap();
    assert_eq!(short_flag.args, ["/repo/src/main.rs"]);

    let nvim_plus = expand("nvim +{line} {file}", file, repo, None).unwrap();
    assert_eq!(nvim_plus.args, ["/repo/src/main.rs"]);
}

#[test]
fn appends_file_when_template_has_no_file_placeholder() {
    let repo = Path::new("/repo");
    let file = Path::new("/repo/file.txt");

    let bare = expand("code", file, repo, None).unwrap();
    assert_eq!(bare.program, "code");
    assert_eq!(bare.args, ["/repo/file.txt"]);

    let with_flags = expand("zed --new", file, repo, Some(9)).unwrap();
    assert_eq!(with_flags.args, ["--new", "/repo/file.txt"]);
}

#[test]
fn extracts_leading_env_assignments_and_rejects_unbalanced_quotes() {
    let repo = Path::new("/repo");
    let file = Path::new("/repo/a.txt");

    let out = expand(
        "FOO=bar WORK={repo} \"/opt/my editor/bin\" {file}",
        file,
        repo,
        None,
    )
    .unwrap();
    assert_eq!(
        out.env,
        [
            ("FOO".to_string(), "bar".to_string()),
            ("WORK".to_string(), "/repo".to_string()),
        ]
    );
    assert_eq!(out.program, "/opt/my editor/bin");
    assert_eq!(out.args, ["/repo/a.txt"]);

    assert!(expand("code \"unbalanced", file, repo, None).is_err());
    assert!(expand("", file, repo, None).is_err());
    assert!(expand("FOO=bar", file, repo, None).is_err());
}

#[test]
fn filename_containing_placeholder_syntax_is_not_double_substituted() {
    let repo = Path::new("/repo");
    let file = Path::new("/repo/{line}/{repo}.txt");

    let out = expand("ed {file} {line}", file, repo, Some(5)).unwrap();
    assert_eq!(out.args, ["/repo/{line}/{repo}.txt", "5"]);
}
