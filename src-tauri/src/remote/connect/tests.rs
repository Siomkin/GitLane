use super::*;

#[test]
fn ssh_asks_through_the_app_only_during_a_connect_and_keeps_host_key_policy() {
    let locator = Locator::parse("ssh://me@devbox:2222/srv/app").unwrap();
    let args = |cmd: &Command| -> Vec<String> {
        cmd.get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect()
    };
    let idle = args(&ssh_command(&locator));
    assert!(idle.windows(2).any(|w| w == ["-o", "BatchMode=yes"]));

    let key = vec![
        "-i".into(),
        "/k".into(),
        "-o".into(),
        "IdentitiesOnly=yes".into(),
    ];
    let _lease = askpass::start(&locator.origin(), Arc::new(|_, _| None), key, false).unwrap();
    let cmd = ssh_command(&locator);
    let args = args(&cmd);
    assert!(!args.iter().any(|a| a.contains("BatchMode")));
    assert!(
        args.windows(4)
            .any(|w| w == ["-i", "/k", "-o", "IdentitiesOnly=yes"])
    );
    assert!(
        cmd.get_envs()
            .any(|(k, v)| k == "SSH_ASKPASS_REQUIRE" && v.is_some_and(|v| v == "force"))
    );
    assert!(args.ends_with(&["-p".into(), "2222".into(), "me@devbox".into(), "--".into()]));
    assert!(!args.iter().any(|a| a.contains("StrictHostKeyChecking")));
    assert!(!args.iter().any(|a| a == "-A" || a.contains("ForwardAgent")));
}

#[test]
fn a_terminal_asks_in_itself_on_its_own_connection() {
    let path = "/srv/it's a $dir\\x";
    let locator = Locator::parse(&format!("ssh://me@devbox:2222{path}")).unwrap();
    let key = ["-i", "/k", "-o", "IdentitiesOnly=yes"].map(String::from);
    let args = terminal_args(&locator, key.to_vec());

    assert_eq!(args[..5], ["-t", "-e", "none", "-S", "none"]);
    assert!(args.windows(4).any(|w| w == key));
    assert!(!args.iter().any(|a| a == "-T" || a == "-A"));
    assert!(!args.iter().any(|a| a.contains("BatchMode")
        || a.contains("StrictHostKeyChecking")
        || a.contains("ForwardAgent")));
    let remote = args.last().unwrap();
    assert!(args.ends_with(&[
        "-p".into(),
        "2222".into(),
        "me@devbox".into(),
        "--".into(),
        remote.clone(),
    ]));
    // Only remote_sh's own wrapping quotes reach the login shell: nothing
    // of the path, whose quote, `$` and backslash fish would read.
    assert!(remote.starts_with("sh -c '") && remote.ends_with('\''));
    assert_eq!(remote.matches('\'').count(), 2, "{remote}");
    assert!(
        !remote.contains('\\') && !remote.contains("srv"),
        "{remote}"
    );
}

#[cfg(unix)]
fn run_terminal_in_awkward_dir(
    tag: &str,
    prepend_bin: Option<&std::path::Path>,
) -> (std::process::Output, std::path::PathBuf) {
    use std::os::unix::fs::PermissionsExt;
    let root = crate::test_support::PrivateTempDir::new(&format!("term-{tag}"));
    let dir = root.path().join("it's a $dir\\x");
    std::fs::create_dir_all(&dir).unwrap();
    let shell = root.path().join("login-shell");
    std::fs::write(&shell, "#!/bin/sh\npwd -P\n").unwrap();
    std::fs::set_permissions(&shell, std::fs::Permissions::from_mode(0o755)).unwrap();
    let locator = Locator::parse(&format!("ssh://devbox{}", dir.display())).unwrap();
    // `pwd -P` resolves symlinks (macOS's temp dir is under one).
    let expected = dir.canonicalize().unwrap();
    let remote = terminal_args(&locator, Vec::new()).pop().unwrap();
    let mut cmd = std::process::Command::new("sh");
    cmd.arg("-c").arg(&remote).env("SHELL", &shell);
    if let Some(bin) = prepend_bin {
        let orig = std::env::var("PATH").unwrap_or_default();
        cmd.env("PATH", format!("{}:{orig}", bin.display()));
    }
    let out = cmd.output().unwrap();
    (out, expected)
}

/// The real command under a POSIX login shell, in a directory whose name
/// holds a quote, a space, `$` and a backslash: the shell `exec`ed there
/// (a stand-in that prints its directory) starts in exactly that place.
#[cfg(unix)]
#[test]
fn a_terminal_command_opens_its_login_shell_in_an_awkward_directory() {
    let (out, expected) = run_terminal_in_awkward_dir("default", None);
    assert!(out.status.success(), "{out:?}");
    assert_eq!(
        String::from_utf8_lossy(&out.stdout).trim_end(),
        expected.to_string_lossy()
    );
}

#[cfg(unix)]
#[test]
fn a_terminal_command_falls_back_to_bsd_base64_decode_flag() {
    use std::os::unix::fs::PermissionsExt;
    let fake_bin = crate::test_support::PrivateTempDir::new("term-b64bin");
    // Mimic macOS <= 13 BSD base64, which rejects `-d` and accepts `-D`.
    let fake_base64 = fake_bin.path().join("base64");
    let orig_path = std::env::var("PATH").unwrap_or_default();
    std::fs::write(
        &fake_base64,
        format!(
            "#!/bin/sh\n\
             if [ \"$1\" = \"-d\" ]; then echo 'base64: invalid option -- d' >&2; exit 64; fi\n\
             if [ \"$1\" = \"-D\" ]; then PATH=\"{orig_path}\" exec base64 -d; fi\n\
             exit 2\n"
        ),
    )
    .unwrap();
    std::fs::set_permissions(&fake_base64, std::fs::Permissions::from_mode(0o755)).unwrap();

    let (out, expected) = run_terminal_in_awkward_dir("b64", Some(fake_bin.path()));

    assert!(out.status.success(), "{out:?}");
    assert!(
        out.stderr.is_empty(),
        "stderr should be clean: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert_eq!(
        String::from_utf8_lossy(&out.stdout).trim_end(),
        expected.to_string_lossy()
    );
}

#[test]
fn launch_config_switches_between_fast_path_and_bootstrap_and_classifies_sentinels() {
    let locator = Locator::parse("ssh://me@devbox/srv/app").unwrap();
    let last_arg = |cmd: &Command| {
        cmd.get_args()
            .last()
            .map(|a| a.to_string_lossy().into_owned())
            .unwrap()
    };

    let (fast_cmd, fast_boot) = agent_command(&locator, &LaunchConfig::default());
    assert!(!fast_boot, "empty launch config keeps fast path");
    assert_eq!(last_arg(&fast_cmd), crate::remote::install::launch_script());

    let configured = LaunchConfig {
        env: vec![crate::git::types::SshEnvVar {
            key: "https_proxy".into(),
            value: "http://127.0.0.1:7890".into(),
        }],
        init_command: Some("eval \"$(setproxy)\"".into()),
    };
    let (boot_cmd, uses_boot) = agent_command(&locator, &configured);
    assert!(uses_boot, "configured launch must wrap in bootstrap");
    assert!(last_arg(&boot_cmd).starts_with("sh -c 'b="));

    let init_stderr = format!(
        "{}\n/etc/setproxy: Permission denied\n{}1\n",
        bootstrap::BOOTSTRAP_STARTED,
        bootstrap::INIT_FAILED_PREFIX
    );
    assert_eq!(
        classify_closed("devbox", true, &init_stderr)
            .code
            .as_deref(),
        Some(ssh_errors::SSH_INIT_COMMAND_FAILED)
    );
    let script_err = classify_closed(
        "devbox",
        false,
        "gitlane-install: /home/me/.gitlane-server must not be a symbolic link\n",
    );
    assert_eq!(script_err.code.as_deref(), Some(ssh_errors::AGENT_INSTALL));
    assert!(
        script_err.message.contains("must not be a symbolic link")
            && !script_err.message.contains("gitlane-install:"),
        "{}",
        script_err.message
    );
    assert_eq!(
        classify_closed(
            "devbox",
            false,
            "me@devbox: Permission denied (publickey).\n"
        )
        .code
        .as_deref(),
        Some(ssh_errors::SSH_AUTH_REQUIRED)
    );
}

#[cfg(unix)]
#[test]
fn hanging_init_command_is_killed_by_watchdog() {
    let home = crate::test_support::PrivateTempDir::new("connect-hang");
    let remote = bootstrap::build_remote_command(&LaunchConfig {
        env: Vec::new(),
        init_command: Some("exec sleep 30".into()),
    });
    let child = Command::new("/bin/sh")
        .arg("-c")
        .arg(&remote.command)
        .env("HOME", home.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let child = Arc::new(Mutex::new(Some(child)));
    let (_hello_read, timed_out) = watchdog_with(
        Arc::clone(&child),
        "ssh://hanging-host".into(),
        Duration::from_millis(120),
        Duration::from_millis(20),
    );
    assert!(
        timed_out.recv_timeout(Duration::from_secs(3)).is_ok(),
        "watchdog must fire on a hanging init command"
    );
    let status = child.lock().unwrap().take().unwrap().wait().unwrap();
    assert!(!status.success(), "hanging child must be terminated");
}
