use super::super::launch::{
    LaunchResolutionPolicy, build_command_from_outcome, build_command_in, launch_editor,
};
use super::super::probe::ResolveOutcome;
use super::super::template;
use crate::test_support::PrivateTempDir;
#[cfg(unix)]
use std::ffi::OsStr;
#[cfg(unix)]
use std::path::Path;
use std::path::PathBuf;

#[test]
fn missing_binary_returns_actionable_error() {
    let dir = PrivateTempDir::new("missing-bin");
    let file = dir.path().join("a.txt");
    std::fs::write(&file, "x").unwrap();

    let err = launch_editor(
        dir.path(),
        &file,
        "gitlane-missing-editor-binary-xyz {file}",
        &[],
        None,
    )
    .unwrap_err();
    assert!(err.contains("gitlane-missing-editor-binary-xyz"), "{err}");
    assert!(err.contains("Settings"), "{err}");
}

#[cfg(unix)]
#[test]
fn build_command_resolves_fallback_and_sets_cwd_args_and_env() {
    let dir = PrivateTempDir::new("build-cmd");
    let workdir = dir.path().join("repo");
    std::fs::create_dir_all(&workdir).unwrap();
    let file = workdir.join("a&b|c$(id).txt");
    std::fs::write(&file, "hello").unwrap();

    let app_bin = dir
        .path()
        .join("Applications/Code.app/Contents/Resources/app/bin/code");
    super::make_executable(&app_bin, "#!/bin/sh\nexit 0\n");

    let app_bin_str = app_bin.to_string_lossy().into_owned();
    let (cmd, program) = build_command_in(
        &workdir,
        &file,
        "MY_VAR=1 code --goto {file}:{line}",
        &[&app_bin_str],
        None,
        "/usr/bin:/bin",
        Some(dir.path()),
    )
    .unwrap();

    assert_eq!(program, "code");
    assert_eq!(cmd.get_program(), app_bin.as_os_str());
    assert_eq!(cmd.get_current_dir(), Some(workdir.as_path()));
    let args: Vec<&OsStr> = cmd.get_args().collect();
    assert_eq!(
        args,
        [OsStr::new("--goto"), file.as_os_str()],
        "shell metacharacters must stay in a single literal arg"
    );
    let envs: Vec<_> = cmd.get_envs().collect();
    assert!(envs.contains(&(OsStr::new("PATH"), Some(OsStr::new("/usr/bin:/bin")))));
    assert!(envs.contains(&(OsStr::new("MY_VAR"), Some(OsStr::new("1")))));
}

#[cfg(unix)]
#[test]
fn launch_editor_spawns_directly_without_shell_expansion() {
    let dir = PrivateTempDir::new("spawn");
    let workdir = dir.path().join("repo");
    std::fs::create_dir_all(&workdir).unwrap();
    let file = workdir.join("a&b|c$(id).txt");
    std::fs::write(&file, "hello").unwrap();

    let out_file = dir.path().join("captured_args.txt");
    let script = dir.path().join("mock_editor.sh");
    super::make_executable(
        &script,
        &format!(
            "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"{}\"\n",
            out_file.display()
        ),
    );

    let template = format!("\"{}\" --goto {{file}}:{{line}}", script.display());
    // Retry briefly if ETXTBSY occurs on Linux right after writing the script.
    let mut last_err = None;
    for _ in 0..20 {
        match launch_editor(&workdir, &file, &template, &[], Some(7)) {
            Ok(()) => {
                last_err = None;
                break;
            }
            Err(err) if err.contains("Text file busy") => {
                last_err = Some(err);
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            Err(err) => panic!("unexpected launch error: {err}"),
        }
    }
    if let Some(err) = last_err {
        panic!("launch failed after retries: {err}");
    }

    let mut captured = String::new();
    for _ in 0..100 {
        if let Ok(text) = std::fs::read_to_string(&out_file)
            && !text.is_empty()
        {
            captured = text;
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    let expected = format!("--goto\n{}:7\n", Path::new(&file).display());
    assert_eq!(captured, expected);
}

#[test]
fn launch_refuses_windows_batch_scripts() {
    let dir = PrivateTempDir::new("batch-launch");
    let workdir = dir.path().join("repo");
    std::fs::create_dir_all(&workdir).unwrap();
    let file = workdir.join("a&b.txt");
    std::fs::write(&file, "x").unwrap();

    let cmd_file = dir.path().join("code.cmd");
    std::fs::write(&cmd_file, "@echo off\r\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&cmd_file, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    let err = build_command_in(
        &workdir,
        &file,
        &format!("\"{}\" {{file}}", cmd_file.display()),
        &[],
        None,
        &dir.path().to_string_lossy(),
        None,
    )
    .unwrap_err();
    assert!(err.contains("cmd.exe"), "{err}");

    let bare_err = build_command_in(
        &workdir,
        &file,
        "code.cmd {file}",
        &[],
        None,
        &dir.path().to_string_lossy(),
        None,
    )
    .unwrap_err();
    assert!(bare_err.contains("cmd.exe"), "{bare_err}");

    let trailing_dot_err = build_command_in(
        &workdir,
        &file,
        "code.cmd. {file}",
        &[],
        None,
        &dir.path().to_string_lossy(),
        None,
    )
    .unwrap_err();
    assert!(trailing_dot_err.contains("cmd.exe"), "{trailing_dot_err}");
}

#[test]
fn require_resolved_policy_never_spawns_unresolved_or_batch_programs() {
    let dir = PrivateTempDir::new("strict-policy");
    let workdir = dir.path().join("repo");
    std::fs::create_dir_all(&workdir).unwrap();
    let file = workdir.join("a.txt");
    std::fs::write(&file, "x").unwrap();

    let expanded_missing = template::expand("code {file}", &file, &workdir, None).unwrap();
    let missing_err = build_command_from_outcome(
        &workdir,
        expanded_missing,
        ResolveOutcome::NotFound,
        "",
        LaunchResolutionPolicy::RequireResolved,
    )
    .unwrap_err();
    assert!(missing_err.contains("Could not find"), "{missing_err}");
    assert!(missing_err.contains("Settings"), "{missing_err}");

    let expanded_batch = template::expand("code {file}", &file, &workdir, None).unwrap();
    let batch_err = build_command_from_outcome(
        &workdir,
        expanded_batch,
        ResolveOutcome::BatchScript,
        "",
        LaunchResolutionPolicy::RequireResolved,
    )
    .unwrap_err();
    assert!(batch_err.contains("cmd.exe"), "{batch_err}");

    let normalized = PathBuf::from(r"C:\Programs\VS Code\Code.exe");
    let expanded_ok = template::expand("code {file}", &file, &workdir, None).unwrap();
    let (cmd, program) = build_command_from_outcome(
        &workdir,
        expanded_ok,
        ResolveOutcome::Executable(normalized.clone()),
        "",
        LaunchResolutionPolicy::RequireResolved,
    )
    .unwrap();
    assert_eq!(program, "code");
    assert_eq!(cmd.get_program(), normalized.as_os_str());
}
