use super::super::probe::{
    ResolveOutcome, executable_token, is_shell_script_target, is_windows_native_executable,
    probe_command, probe_command_in, resolve_windows_outcome,
};
use super::super::{ExternalEditor, probe_editor};
use super::TempDir;
use std::path::{Path, PathBuf};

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

#[cfg(unix)]
#[test]
fn probe_command_in_skips_conflicting_builtin_app_bundle_symlink_on_path() {
    use std::os::unix::fs::symlink;

    let temp = TempDir::new("probe-cursor-code-symlink");
    let path_bin = temp.0.join("path-bin");
    std::fs::create_dir_all(&path_bin).unwrap();

    let cursor_cli = temp
        .0
        .join("Applications/Cursor.app/Contents/Resources/app/bin/code");
    let vscode_cli = temp
        .0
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
        .0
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
    let insiders_bin = temp.0.join("insiders-bin");
    std::fs::create_dir_all(&insiders_bin).unwrap();
    let insiders_cli = temp
        .0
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

    let wrapper_bin = temp.0.join("wrapper-bin");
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
    let temp = TempDir::new("probe-cursor-bundle-over-shim");
    let local_bin = temp.0.join("local-bin");
    let path_shim = local_bin.join("cursor");
    let cursor_bundle_cli = temp
        .0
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

#[test]
fn windows_batch_normalization_catches_trailing_dots_spaces_and_ads() {
    for batch in [
        "code.cmd",
        "code.CMD",
        "code.cmd.",
        "code.cmd   ",
        "code.bat. .",
        r"C:\Tools\code.cmd::$DATA",
        r"C:\Tools\editor.BAT.",
    ] {
        assert!(
            is_shell_script_target(Path::new(batch)),
            "{batch:?} must be rejected as a batch target"
        );
        assert!(
            !is_windows_native_executable(Path::new(batch)),
            "{batch:?} must not be treated as a native Windows executable"
        );
    }

    for native in ["Code.exe", r"C:\Tools\Code.EXE", r"C:\Tools\tool.com"] {
        assert!(
            is_windows_native_executable(Path::new(native)),
            "{native:?} should be accepted as a native Windows executable"
        );
        assert!(!is_shell_script_target(Path::new(native)));
    }

    for non_native in ["code", r"C:\Tools\code.ps1", r"C:\Tools\code.vbs"] {
        assert!(
            !is_windows_native_executable(Path::new(non_native)),
            "{non_native:?} must not be accepted as a native Windows executable"
        );
    }
}

#[test]
fn windows_resolver_preserves_canonical_verbatim_path() {
    let temp = TempDir::new("win-verbatim");
    let exe = temp.0.join("Code.exe");
    std::fs::write(&exe, "MZ").unwrap();
    let verbatim = PathBuf::from(r"\\?\C:\Programs.\VS Code\Code.exe");

    let outcome = resolve_windows_outcome(
        &exe.to_string_lossy(),
        &[],
        &[],
        None,
        ".COM;.EXE;.BAT;.CMD",
        |_| Some(verbatim.clone()),
    );
    assert_eq!(outcome, ResolveOutcome::Executable(verbatim));
}

#[test]
fn windows_resolver_skips_earlier_batch_wrapper_and_finds_later_native_exe() {
    let temp = TempDir::new("win-path-filter");
    let dir1 = temp.0.join("dir1");
    let dir2 = temp.0.join("dir2");
    std::fs::create_dir_all(&dir1).unwrap();
    std::fs::create_dir_all(&dir2).unwrap();

    // Earlier PATH dir has a batch wrapper; later PATH dir has the native exe.
    std::fs::write(dir1.join("code.CMD"), "@echo off\r\n").unwrap();
    let native_exe = dir2.join("code.EXE");
    std::fs::write(&native_exe, "MZ").unwrap();

    let outcome = resolve_windows_outcome("code", &[dir1, dir2], &[], None, ".CMD;.EXE", |p| {
        std::fs::canonicalize(p).ok()
    });
    assert_eq!(
        outcome,
        ResolveOutcome::Executable(std::fs::canonicalize(&native_exe).unwrap())
    );

    // Same directory with PATHEXT listing .BAT before .EXE still skips .BAT.
    let dir3 = temp.0.join("dir3");
    std::fs::create_dir_all(&dir3).unwrap();
    std::fs::write(dir3.join("subl.BAT"), "@echo off\r\n").unwrap();
    let subl_exe = dir3.join("subl.EXE");
    std::fs::write(&subl_exe, "MZ").unwrap();

    let same_dir_outcome = resolve_windows_outcome("subl", &[dir3], &[], None, ".BAT;.EXE", |p| {
        std::fs::canonicalize(p).ok()
    });
    assert_eq!(
        same_dir_outcome,
        ResolveOutcome::Executable(std::fs::canonicalize(&subl_exe).unwrap())
    );
}

#[test]
fn windows_resolver_falls_back_to_native_exe_and_rejects_canonical_batch_targets() {
    let temp = TempDir::new("win-canonical");
    let dir1 = temp.0.join("dir1");
    let fallback_dir = temp.0.join("fallback");
    std::fs::create_dir_all(&dir1).unwrap();
    std::fs::create_dir_all(&fallback_dir).unwrap();

    // Batch wrapper on PATH + native exe in fallbacks -> resolves to fallback.
    std::fs::write(dir1.join("code.CMD"), "@echo off\r\n").unwrap();
    let fallback_exe = fallback_dir.join("Code.exe");
    std::fs::write(&fallback_exe, "MZ").unwrap();
    let fallback_str = fallback_exe.to_string_lossy().into_owned();

    let fallback_outcome = resolve_windows_outcome(
        "code",
        std::slice::from_ref(&dir1),
        &[&fallback_str],
        None,
        ".CMD;.EXE",
        |p| std::fs::canonicalize(p).ok(),
    );
    assert_eq!(
        fallback_outcome,
        ResolveOutcome::Executable(std::fs::canonicalize(&fallback_exe).unwrap())
    );

    // Batch wrapper alone (no fallback) -> BatchScript.
    let batch_only = resolve_windows_outcome(
        "code",
        std::slice::from_ref(&dir1),
        &[],
        None,
        ".CMD;.EXE",
        |p| std::fs::canonicalize(p).ok(),
    );
    assert_eq!(batch_only, ResolveOutcome::BatchScript);

    // File whose canonical target is a .cmd batch script -> BatchScript.
    let disguised = dir1.join("editor.exe");
    let real_cmd = dir1.join("wrapper.cmd");
    std::fs::write(&disguised, "MZ").unwrap();
    std::fs::write(&real_cmd, "@echo off\r\n").unwrap();

    let disguised_outcome = resolve_windows_outcome(
        &disguised.to_string_lossy(),
        &[],
        &[],
        None,
        ".COM;.EXE;.BAT;.CMD",
        |_| Some(real_cmd.clone()),
    );
    assert_eq!(disguised_outcome, ResolveOutcome::BatchScript);

    // Non-native file (extensionless POSIX shim) -> NotFound.
    let shim = dir1.join("zed");
    std::fs::write(&shim, "#!/bin/sh\n").unwrap();
    let shim_outcome = resolve_windows_outcome(
        &shim.to_string_lossy(),
        &[],
        &[],
        None,
        ".COM;.EXE;.BAT;.CMD",
        |p| std::fs::canonicalize(p).ok(),
    );
    assert_eq!(shim_outcome, ResolveOutcome::NotFound);
}
