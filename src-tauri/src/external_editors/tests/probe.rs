use super::super::probe::{executable_token, probe_command, probe_command_in};
use super::super::{ExternalEditor, probe_editor};
use super::TempDir;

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
    let temp = TempDir::new("probe");
    let path_bin = temp.0.join("path-bin");
    let home = temp.0.join("home");
    let app_cli = temp
        .0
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
    let non_exec = temp.0.join("plain-file");
    std::fs::write(&non_exec, "not executable").unwrap();
    let non_exec_res = probe_command_in(
        &format!("\"{}\"", non_exec.display()),
        &path_str,
        &[],
        Some(&home),
    );
    assert!(!non_exec_res.available);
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

#[test]
fn probe_rejects_windows_batch_script_targets() {
    let dir = TempDir::new("batch-probe");
    let cmd_file = dir.0.join("code.cmd");
    let bat_file = dir.0.join("editor.bat");
    std::fs::write(&cmd_file, "@echo off\r\n").unwrap();
    std::fs::write(&bat_file, "@echo off\r\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&cmd_file, std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::set_permissions(&bat_file, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    let path_str = dir.0.to_string_lossy();
    assert!(!probe_command_in("code.cmd {file}", &path_str, &[], None).available);
    assert!(!probe_command_in("editor.BAT {file}", &path_str, &[], None).available);
    assert!(
        !probe_command_in(
            &format!("\"{}\" {{file}}", cmd_file.display()),
            &path_str,
            &[],
            None
        )
        .available
    );
}
