//! Launching the external editor through the checked worktree lookup: nothing
//! outside the repository may reach the editor's command line.

use super::launch_in_editor;
use crate::test_support::TestRepo;

#[test]
fn open_path_in_editor_rejects_escapes_dot_git_and_missing_files() {
    let repo = TestRepo::new("editor-bad");
    assert!(launch_in_editor(repo.path(), "../outside.txt", "true {file}", &[], None).is_err());
    assert!(launch_in_editor(repo.path(), ".git/config", "true {file}", &[], None).is_err());
    assert!(launch_in_editor(repo.path(), ".GIT/config", "true {file}", &[], None).is_err());
    assert!(launch_in_editor(repo.path(), "missing.txt", "true {file}", &[], None).is_err());
}

#[cfg(unix)]
#[test]
fn open_path_in_editor_rejects_symlink_escapes_and_passes_literal_filenames() {
    use std::fs;
    use std::os::unix::fs::{PermissionsExt, symlink};
    use std::path::Path;

    let repo = TestRepo::new("editor-ok");
    let outside = TestRepo::new("editor-outside");
    let outside_file = outside.root().join("secret.txt");
    fs::write(&outside_file, "secret").unwrap();
    symlink(&outside_file, repo.root().join("escape-leaf.txt")).unwrap();
    symlink(outside.root(), repo.root().join("escape-dir")).unwrap();

    assert!(
        launch_in_editor(repo.path(), "escape-leaf.txt", "true {file}", &[], None).is_err(),
        "symlink leaf pointing outside worktree must be refused"
    );
    assert!(
        launch_in_editor(
            repo.path(),
            "escape-dir/secret.txt",
            "true {file}",
            &[],
            None
        )
        .is_err(),
        "ancestor symlink pointing outside worktree must be refused"
    );

    let out_file = outside.root().join("args.txt");
    let tmp_file = outside.root().join("args.txt.tmp");
    let script = outside.root().join("mock-editor.sh");
    fs::write(
        &script,
        format!(
            "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"{}\" && mv \"{}\" \"{}\"\n",
            tmp_file.display(),
            tmp_file.display(),
            out_file.display()
        ),
    )
    .unwrap();
    fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
    let template = format!("\"{}\" {{repo}} {{file}}:{{line}}", script.display());

    for name in ["a&b|c$(id).txt", "with spaces.txt", "-leading-dash.txt"] {
        let _ = fs::remove_file(&out_file);
        let _ = fs::remove_file(&tmp_file);
        fs::write(repo.root().join(name), "ok\n").unwrap();

        let mut launched = None;
        for _ in 0..20 {
            match launch_in_editor(repo.path(), name, &template, &[], Some(12)) {
                Ok(msg) => {
                    launched = Some(msg);
                    break;
                }
                Err(err) if err.contains("Text file busy") => {
                    std::thread::sleep(std::time::Duration::from_millis(10));
                }
                Err(err) => panic!("unexpected error for {name}: {err}"),
            }
        }
        assert!(launched.is_some(), "expected launch success for {name}");

        let mut captured = String::new();
        for _ in 0..300 {
            if let Ok(text) = fs::read_to_string(&out_file)
                && !text.is_empty()
            {
                captured = text;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        let expected_repo = repo.root().canonicalize().unwrap();
        let expected_file = expected_repo.join(name);
        let lines: Vec<&str> = captured.lines().collect();
        assert_eq!(lines.len(), 2, "unexpected args for {name}: {captured:?}");
        assert_eq!(Path::new(lines[0]).canonicalize().unwrap(), expected_repo);
        assert_eq!(
            lines[1]
                .strip_suffix(":12")
                .map(|p| Path::new(p).canonicalize().unwrap()),
            Some(expected_file)
        );
    }
}
