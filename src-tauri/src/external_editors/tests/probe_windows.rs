use super::super::probe::{
    ResolveOutcome, is_shell_script_target, is_windows_native_executable, probe_command_in,
    resolve_windows_outcome,
};
use crate::test_support::PrivateTempDir;
use std::path::{Path, PathBuf};

#[test]
fn probe_rejects_windows_batch_script_targets() {
    let dir = PrivateTempDir::new("batch-probe");
    let cmd_file = dir.path().join("code.cmd");
    let bat_file = dir.path().join("editor.bat");
    std::fs::write(&cmd_file, "@echo off\r\n").unwrap();
    std::fs::write(&bat_file, "@echo off\r\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&cmd_file, std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::set_permissions(&bat_file, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    let path_str = dir.path().to_string_lossy();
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
    let temp = PrivateTempDir::new("win-verbatim");
    let exe = temp.path().join("Code.exe");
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
    let temp = PrivateTempDir::new("win-path-filter");
    let dir1 = temp.path().join("dir1");
    let dir2 = temp.path().join("dir2");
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
    let dir3 = temp.path().join("dir3");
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
    let temp = PrivateTempDir::new("win-canonical");
    let dir1 = temp.path().join("dir1");
    let fallback_dir = temp.path().join("fallback");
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
