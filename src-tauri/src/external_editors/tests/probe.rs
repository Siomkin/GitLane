#[cfg(unix)]
use super::super::probe::probe_command_in;
use super::super::probe::{executable_token, probe_command};
use super::super::{ExternalEditor, probe_editor};
#[cfg(unix)]
use crate::test_support::PrivateTempDir;

#[test]
fn executable_token_skips_env_and_handles_quotes() {
    assert_eq!(
        executable_token("code --goto {file}:{line}").as_deref(),
        Some("code")
    );
    assert_eq!(
        executable_token("FOO=bar BAZ=1 zed {file}").as_deref(),
        Some("zed")
    );
    assert_eq!(
        executable_token(
            "\"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code\" {file}"
        )
        .as_deref(),
        Some("/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code")
    );
    assert_eq!(
        executable_token("/a=b/editor {file}").as_deref(),
        Some("/a=b/editor")
    );
    assert_eq!(executable_token(""), None);
    assert_eq!(executable_token("   "), None);
    assert_eq!(executable_token("FOO=bar"), None);
    assert_eq!(executable_token("\"unterminated"), None);
    assert_eq!(executable_token("'unterminated"), None);
}

#[test]
fn probe_command_rejects_unbalanced_quotes_and_empty_without_panicking() {
    for bad in ["", "   ", "FOO=bar", "\"unbalanced", "'unbalanced"] {
        let res = probe_command(bad);
        assert!(!res.available, "{bad:?} should be unavailable");
        assert_eq!(res.resolved_path, None);
    }
}

#[test]
fn probe_command_resolves_explicit_executable_and_rejects_absent() {
    let exe = std::env::current_exe().unwrap();
    let cmd = format!("\"{}\" --flag", exe.display());
    let res = probe_command(&cmd);
    assert!(res.available);
    assert_eq!(
        res.resolved_path.as_deref(),
        Some(exe.to_string_lossy().as_ref())
    );

    let missing = probe_command("gitlane-definitely-absent-editor-binary");
    assert!(!missing.available);
    assert_eq!(missing.resolved_path, None);
}

#[test]
fn probe_editor_delegates_to_command_probe() {
    let exe = std::env::current_exe().unwrap();
    let ed = ExternalEditor {
        id: "test".into(),
        name: "Test".into(),
        command: format!("\"{}\" {{file}}", exe.display()),
        enabled: true,
        builtin: false,
        available: false,
        resolved_path: None,
    };
    let res = probe_editor(&ed);
    assert!(res.available);
}

#[cfg(unix)]
#[test]
fn probe_command_in_finds_path_hits_and_macos_bundle_fallbacks_including_tilde() {
    let temp = PrivateTempDir::new("probe");
    let path_bin = temp.path().join("path-bin");
    let home = temp.path().join("home");
    let app_cli = temp
        .path()
        .join("Applications/VSCode.app/Contents/Resources/app/bin/code");
    let home_app_cli = home.join("Applications/Zed.app/Contents/MacOS/cli");

    super::make_executable(&path_bin.join("my-editor"), "#!/bin/sh\n");
    super::make_executable(&app_cli, "#!/bin/sh\n");
    super::make_executable(&home_app_cli, "#!/bin/sh\n");

    let path_str = path_bin.to_string_lossy();
    let hit = probe_command_in("FOO=1 my-editor {file}", &path_str, &[], Some(&home));
    assert!(hit.available);
    assert_eq!(
        hit.resolved_path.as_deref(),
        Some(path_bin.join("my-editor").to_string_lossy().as_ref())
    );

    let app_str = app_cli.to_string_lossy().into_owned();
    let fallback_hit = probe_command_in(
        "code --goto {file}:{line}",
        &path_str,
        &[&app_str],
        Some(&home),
    );
    assert!(fallback_hit.available);
    assert_eq!(
        fallback_hit.resolved_path.as_deref(),
        Some(app_str.as_str())
    );

    let tilde_hit = probe_command_in(
        "zed {file}:{line}",
        &path_str,
        &["~/Applications/Zed.app/Contents/MacOS/cli"],
        Some(&home),
    );
    assert!(tilde_hit.available);
    assert_eq!(
        tilde_hit.resolved_path.as_deref(),
        Some(home_app_cli.to_string_lossy().as_ref())
    );

    // Non-executable plain file must not be reported available.
    let non_exec = temp.path().join("plain-file");
    std::fs::write(&non_exec, "not executable").unwrap();
    let non_exec_res = probe_command_in(
        &format!("\"{}\"", non_exec.display()),
        &path_str,
        &[],
        Some(&home),
    );
    assert!(!non_exec_res.available);
}

#[cfg(unix)]
#[test]
fn probe_command_in_skips_conflicting_builtin_app_bundle_symlink_on_path() {
    use std::os::unix::fs::symlink;

    let temp = PrivateTempDir::new("probe-cursor-code-symlink");
    let path_bin = temp.path().join("path-bin");
    std::fs::create_dir_all(&path_bin).unwrap();

    let cursor_cli = temp
        .path()
        .join("Applications/Cursor.app/Contents/Resources/app/bin/code");
    let vscode_cli = temp
        .path()
        .join("Applications/Visual Studio Code.app/Contents/Resources/app/bin/code");
    super::make_executable(&cursor_cli, "#!/bin/sh\n");
    super::make_executable(&vscode_cli, "#!/bin/sh\n");

    let path_code = path_bin.join("code");
    symlink(&cursor_cli, &path_code).unwrap();

    let path_str = path_bin.to_string_lossy();
    let vscode_str = vscode_cli.to_string_lossy().into_owned();

    // When Visual Studio Code.app is installed, the Cursor symlink on PATH is
    // skipped and VS Code resolves to its own bundle fallback.
    let with_vscode =
        probe_command_in("code --goto {file}:{line}", &path_str, &[&vscode_str], None);
    assert!(with_vscode.available);
    assert_eq!(
        with_vscode.resolved_path.as_deref(),
        Some(vscode_str.as_str())
    );

    // Without the VS Code fallback present on disk, the Cursor symlink is still
    // skipped so VS Code reports unavailable instead of resolving to Cursor.app.
    let missing_vscode = temp
        .path()
        .join("Missing/Visual Studio Code.app/Contents/Resources/app/bin/code");
    let missing_vscode_str = missing_vscode.to_string_lossy().into_owned();
    let without_vscode = probe_command_in(
        "code --goto {file}:{line}",
        &path_str,
        &[&missing_vscode_str],
        None,
    );
    assert!(!without_vscode.available);
    assert_eq!(without_vscode.resolved_path, None);

    // Non-conflicting bundles (e.g. VS Code Insiders) and custom wrappers on
    // PATH still resolve normally.
    let insiders_bin = temp.path().join("insiders-bin");
    std::fs::create_dir_all(&insiders_bin).unwrap();
    let insiders_cli = temp
        .path()
        .join("Applications/Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code");
    super::make_executable(&insiders_cli, "#!/bin/sh\n");
    let insiders_link = insiders_bin.join("code");
    symlink(&insiders_cli, &insiders_link).unwrap();

    let insiders_res = probe_command_in(
        "code --goto {file}:{line}",
        &insiders_bin.to_string_lossy(),
        &[&missing_vscode_str],
        None,
    );
    assert!(insiders_res.available);
    assert_eq!(
        insiders_res.resolved_path.as_deref(),
        Some(insiders_link.to_string_lossy().as_ref())
    );

    let wrapper_bin = temp.path().join("wrapper-bin");
    let wrapper_code = wrapper_bin.join("code");
    super::make_executable(&wrapper_code, "#!/bin/sh\n");
    let wrapper_res = probe_command_in(
        "code --goto {file}:{line}",
        &wrapper_bin.to_string_lossy(),
        &[&missing_vscode_str],
        None,
    );
    assert!(wrapper_res.available);
    assert_eq!(
        wrapper_res.resolved_path.as_deref(),
        Some(wrapper_code.to_string_lossy().as_ref())
    );
}

#[cfg(unix)]
#[test]
fn probe_command_in_prefers_app_bundle_fallback_over_path_shim() {
    let temp = PrivateTempDir::new("probe-cursor-bundle-over-shim");
    let local_bin = temp.path().join("local-bin");
    let path_shim = local_bin.join("cursor");
    let cursor_bundle_cli = temp
        .path()
        .join("Applications/Cursor.app/Contents/Resources/app/bin/cursor");

    super::make_executable(
        &path_shim,
        "#!/bin/sh\necho 'No Cursor IDE installation found'\n",
    );
    super::make_executable(&cursor_bundle_cli, "#!/bin/sh\n");

    let path_str = local_bin.to_string_lossy();
    let bundle_str = cursor_bundle_cli.to_string_lossy().into_owned();

    let res = probe_command_in(
        "cursor --goto {file}:{line}",
        &path_str,
        &[&bundle_str],
        None,
    );
    assert!(res.available);
    assert_eq!(res.resolved_path.as_deref(), Some(bundle_str.as_str()));
}

#[test]
fn probe_never_executes_shell_metacharacters() {
    let marker = std::env::temp_dir().join("gitlane_editor_probe_must_not_run");
    let _ = std::fs::remove_file(&marker);
    let payload = format!("editor; touch {} #", marker.display());
    let res = probe_command(&payload);
    assert!(!res.available);
    assert!(!marker.exists());
    let _ = std::fs::remove_file(&marker);
}
