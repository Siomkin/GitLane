//! POSIX `sh` bootstrap for starting `gitlane-agent` with per-connection
//! environment variables and an optional pre-agent init command.
//!
//! Only `connect` uses this wrapper: agent installation (`install.rs`) and the
//! integrated remote terminal (`terminal_args`) stay untouched. When neither
//! `env` nor `init_command` is set, the fast path runs
//! [`super::install::launch_script`] directly.

use std::fmt::Write;

use base64::Engine;

use crate::git::types::SshEnvVar;

/// Maximum length in bytes of the remote command string passed to `ssh`.
/// Stays safely below Windows `CreateProcessW` (32,767 UTF-16 chars) and Linux
/// `MAX_ARG_STRLEN` (128 KiB) after base64 expansion.
pub const MAX_REMOTE_COMMAND_BYTES: usize = 24 * 1024;

/// Written to stderr as soon as the POSIX `sh` bootstrap begins executing.
pub const BOOTSTRAP_STARTED: &str = "__GITLANE_BOOTSTRAP_STARTED__";

/// Written to stderr immediately before `exec "$__gl_agent"`, after init and
/// env exports have succeeded and stdio has been restored.
pub const BOOTSTRAP_EXEC: &str = "__GITLANE_BOOTSTRAP_EXEC__";

/// Prefix written to stderr by the `EXIT` trap when bootstrap aborts before
/// reaching the `exec` phase, followed by the exit status.
pub const INIT_FAILED_PREFIX: &str = "__GITLANE_INIT_FAILED__:";

/// Per-connection agent launch configuration.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LaunchConfig {
    pub env: Vec<SshEnvVar>,
    pub init_command: Option<String>,
}

impl LaunchConfig {
    pub fn is_empty(&self) -> bool {
        self.env.is_empty() && self.init_command.is_none()
    }
}

/// The remote command argument passed to `ssh -- <command>`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteCommand {
    pub command: String,
    pub uses_bootstrap: bool,
}

/// Build the remote command to start the installed agent. Empty configs keep
/// the direct hardened launch script; configured connections wrap a
/// base64-encoded POSIX `sh` script (with Linux/macOS `-d`/`-D` fallback) so
/// fish/tcsh login shells never parse user characters, then run the same
/// ownership/symlink/ACL verification before `exec`ing the agent.
pub fn build_remote_command(config: &LaunchConfig) -> RemoteCommand {
    if config.is_empty() {
        return RemoteCommand {
            command: super::install::launch_script(),
            uses_bootstrap: false,
        };
    }
    let script = build_inner_script(config);
    let encoded = base64::engine::general_purpose::STANDARD.encode(script.as_bytes());
    // macOS <= 13 BSD base64 accepts `-D`, while Linux/BusyBox and macOS 14+ accept `-d`.
    RemoteCommand {
        command: format!(
            "sh -c 'b={encoded}; s=$(printf %s \"$b\" | base64 -d 2>/dev/null || printf %s \"$b\" | base64 -D) && eval \"$s\"'"
        ),
        uses_bootstrap: true,
    }
}

fn posix_single_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', r"'\''"))
}

fn build_inner_script(config: &LaunchConfig) -> String {
    let mut script = String::new();
    script.push_str("__gl_phase=init\n");
    let _ = writeln!(
        script,
        "trap '__gl_rc=$?; if [ \"$__gl_phase\" != \"exec\" ]; then if [ \"$__gl_rc\" -eq 0 ]; then __gl_rc=1; fi; printf \"{INIT_FAILED_PREFIX}%s\\n\" \"$__gl_rc\" >&2; exit \"$__gl_rc\"; fi' EXIT"
    );
    let _ = writeln!(script, "printf '%s\\n' '{BOOTSTRAP_STARTED}' >&2");
    // Isolate JSON-RPC stdout (fd 3) and stdin (fd 4) while init/env run.
    script.push_str("exec 3>&1 4<&0\n");
    script.push_str("exec 1>&2 </dev/null\n");
    script.push_str("set -e\n");
    if let Some(init_command) = config.init_command.as_deref() {
        let quoted = posix_single_quote(init_command);
        let _ = writeln!(script, "eval {quoted}");
        script.push_str("__gl_rc=$?\n");
        script.push_str("if [ \"$__gl_rc\" -ne 0 ]; then exit \"$__gl_rc\"; fi\n");
    }
    script.push_str("__gl_phase=env\n");
    for entry in &config.env {
        let quoted = posix_single_quote(&entry.value);
        let _ = writeln!(script, "export {}={quoted}", entry.key);
    }
    script.push_str("__gl_phase=exec\n");
    script.push_str("trap - EXIT\n");
    script.push_str("set +e\n");
    script.push_str("exec 1>&3 3>&- 0<&4 4<&-\n");
    let _ = writeln!(script, "printf '%s\\n' '{BOOTSTRAP_EXEC}' >&2");
    script.push_str(&super::install::launch_body());
    script.push('\n');
    script
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env_var(key: &str, value: &str) -> SshEnvVar {
        SshEnvVar {
            key: key.into(),
            value: value.into(),
        }
    }

    #[test]
    fn fast_path_leaves_direct_agent_command_unchanged() {
        let built = build_remote_command(&LaunchConfig::default());
        assert!(!built.uses_bootstrap, "empty config should not wrap");
        assert_eq!(built.command, crate::remote::install::launch_script());
    }

    #[test]
    fn outer_wrapper_keeps_special_characters_out_of_the_login_shell() {
        let config = LaunchConfig {
            env: vec![env_var("PROXY_VAL", "it's a $val \\ ! \"quoted\"")],
            init_command: Some("echo 'hi' && export FOO=\"a\\b!$\"".into()),
        };
        let built = build_remote_command(&config);
        assert!(built.uses_bootstrap, "non-empty config must use bootstrap");
        assert!(
            built.command.starts_with("sh -c '") && built.command.ends_with('\''),
            "wrapper must be sh -c '...': {}",
            built.command
        );
        assert_eq!(
            built.command.matches('\'').count(),
            2,
            "no inner quotes should reach fish/tcsh: {}",
            built.command
        );
        assert!(
            !built.command.contains('\\')
                && !built.command.contains('!')
                && !built.command.contains("PROXY_VAL"),
            "no user characters should appear unencoded: {}",
            built.command
        );
    }

    #[cfg(unix)]
    mod unix_exec {
        use std::io::Write;
        use std::os::unix::fs::PermissionsExt;
        use std::path::Path;
        use std::process::{Command, Output, Stdio};

        use super::*;
        use crate::remote::ssh_errors::{self, AGENT_INSTALL, SSH_INIT_COMMAND_FAILED};
        use crate::test_support::PrivateTempDir;

        struct FakeAgent {
            home: PrivateTempDir,
        }

        impl FakeAgent {
            fn new(body: &str) -> Self {
                let home = PrivateTempDir::new("bootstrap");
                let dir = home
                    .path()
                    .join(".gitlane-server")
                    .join(env!("CARGO_PKG_VERSION"));
                let full = dir.join("gitlane-agent");
                std::fs::create_dir_all(&dir).unwrap();
                std::fs::write(&full, format!("#!/bin/sh\n{body}\n")).unwrap();
                std::fs::set_permissions(&full, std::fs::Permissions::from_mode(0o755)).unwrap();
                Self { home }
            }

            fn run(&self, config: &LaunchConfig, stdin_bytes: &[u8]) -> Output {
                self.run_with_path(config, stdin_bytes, None)
            }

            fn run_with_path(
                &self,
                config: &LaunchConfig,
                stdin_bytes: &[u8],
                prepend_bin: Option<&Path>,
            ) -> Output {
                let remote = build_remote_command(config);
                let mut cmd = Command::new("/bin/sh");
                cmd.arg("-c")
                    .arg(&remote.command)
                    .env("HOME", self.home.path())
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped());
                if let Some(bin) = prepend_bin {
                    let orig = std::env::var("PATH").unwrap_or_default();
                    cmd.env("PATH", format!("{}:{orig}", bin.display()));
                }
                let mut child = cmd.spawn().unwrap();
                if let Some(mut stdin) = child.stdin.take() {
                    let _ = stdin.write_all(stdin_bytes);
                }
                child.wait_with_output().unwrap()
            }
        }

        #[test]
        fn init_runs_before_explicit_env_overrides_and_preserves_special_chars() {
            let agent = FakeAgent::new(
                r#"printf 'HTTPS=%s\nNO=%s\nTRICKY=%s\n' "$https_proxy" "$no_proxy" "$TRICKY""#,
            );
            let tricky = r#"it's $HOME \ "quoted" ! `nope`"#;
            let config = LaunchConfig {
                init_command: Some(
                    "export https_proxy=http://from-init:7890 no_proxy=localhost".into(),
                ),
                env: vec![
                    env_var("no_proxy", "localhost,.corp"),
                    env_var("TRICKY", tricky),
                ],
            };
            let out = agent.run(&config, b"");
            let stdout = String::from_utf8_lossy(&out.stdout);
            let stderr = String::from_utf8_lossy(&out.stderr);
            assert!(out.status.success(), "stderr: {stderr}");
            assert_eq!(
                stdout,
                format!("HTTPS=http://from-init:7890\nNO=localhost,.corp\nTRICKY={tricky}\n")
            );
            assert!(stderr.contains(BOOTSTRAP_STARTED), "{stderr}");
            assert!(stderr.contains(BOOTSTRAP_EXEC), "{stderr}");
            assert!(!stderr.contains(INIT_FAILED_PREFIX), "{stderr}");
        }

        #[test]
        fn isolates_chatty_init_stdout_and_preserves_agent_stdin() {
            let agent = FakeAgent::new(
                r#"IFS= read -r line; printf 'FRAME=%s;FROM_INIT=%s\n' "$line" "$FROM_INIT""#,
            );
            let config = LaunchConfig {
                init_command: Some(
                    "echo 'banner line 1'\necho 'banner line 2'\nread _unused || true\nexport FROM_INIT=ok"
                        .into(),
                ),
                env: Vec::new(),
            };
            let out = agent.run(&config, b"{\"id\":1}\n");
            let stdout = String::from_utf8_lossy(&out.stdout);
            let stderr = String::from_utf8_lossy(&out.stderr);
            assert!(out.status.success(), "stderr: {stderr}");
            assert_eq!(stdout, "FRAME={\"id\":1};FROM_INIT=ok\n");
            assert!(stderr.contains("banner line 1"), "{stderr}");
            assert!(stderr.contains("banner line 2"), "{stderr}");
        }

        #[test]
        fn aborts_before_exec_on_nonzero_init_exit() {
            let agent = FakeAgent::new(r#"touch "$HOME/ran"; echo agent-ran"#);
            let config = LaunchConfig {
                init_command: Some("echo 'Permission denied' >&2; exit 7".into()),
                env: vec![env_var("FOO", "bar")],
            };
            let out = agent.run(&config, b"");
            let stderr = String::from_utf8_lossy(&out.stderr);
            assert!(!out.status.success(), "nonzero init must fail");
            assert!(out.stdout.is_empty(), "nothing should reach stdout");
            assert!(
                !agent.home.path().join("ran").exists(),
                "agent must not start"
            );
            assert!(stderr.contains(BOOTSTRAP_STARTED), "{stderr}");
            assert!(stderr.contains("__GITLANE_INIT_FAILED__:7"), "{stderr}");
            assert!(!stderr.contains(BOOTSTRAP_EXEC), "{stderr}");
            let err = ssh_errors::classify_bootstrap("devbox", &stderr);
            assert_eq!(err.code.as_deref(), Some(SSH_INIT_COMMAND_FAILED));
            assert!(err.message.contains("exit 7"), "{}", err.message);
            assert!(err.message.contains("Permission denied"), "{}", err.message);
        }

        #[test]
        fn aborts_before_exec_on_init_syntax_error() {
            let agent = FakeAgent::new(r#"touch "$HOME/ran""#);
            let config = LaunchConfig {
                init_command: Some("if then".into()),
                env: Vec::new(),
            };
            let out = agent.run(&config, b"");
            let stderr = String::from_utf8_lossy(&out.stderr);
            assert!(!out.status.success(), "syntax error must fail");
            assert!(
                !agent.home.path().join("ran").exists(),
                "agent must not start"
            );
            assert!(stderr.contains(BOOTSTRAP_STARTED), "{stderr}");
            assert!(!stderr.contains(BOOTSTRAP_EXEC), "{stderr}");
            let err = ssh_errors::classify_bootstrap("devbox", &stderr);
            assert_eq!(err.code.as_deref(), Some(SSH_INIT_COMMAND_FAILED));
        }

        #[test]
        fn falls_back_to_bsd_base64_decode_flag() {
            let agent = FakeAgent::new(r#"printf 'VAL=%s\n' "$TEST_VAR""#);
            let fake_bin = PrivateTempDir::new("bootstrap-b64bin");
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

            let config = LaunchConfig {
                env: vec![env_var("TEST_VAR", "bsd-ok")],
                init_command: None,
            };
            let out = agent.run_with_path(&config, b"", Some(fake_bin.path()));
            assert!(
                out.status.success(),
                "stderr: {}",
                String::from_utf8_lossy(&out.stderr)
            );
            assert_eq!(String::from_utf8_lossy(&out.stdout), "VAL=bsd-ok\n");
        }

        #[test]
        fn refuses_symlinked_install_root_after_bootstrap_exec() {
            let target = PrivateTempDir::new("bootstrap-sym-target");
            let target_base = target.path().join("server");
            let target_dir = target_base.join(env!("CARGO_PKG_VERSION"));
            std::fs::create_dir_all(&target_dir).unwrap();
            let marker = target.path().join("ran");
            let target_agent = target_dir.join("gitlane-agent");
            std::fs::write(
                &target_agent,
                format!("#!/bin/sh\ntouch \"{}\"\n", marker.display()),
            )
            .unwrap();
            std::fs::set_permissions(&target_agent, std::fs::Permissions::from_mode(0o755))
                .unwrap();

            let home = PrivateTempDir::new("bootstrap-sym-home");
            std::os::unix::fs::symlink(&target_base, home.path().join(".gitlane-server")).unwrap();

            let config = LaunchConfig {
                env: vec![env_var("FOO", "bar")],
                init_command: None,
            };
            let remote = build_remote_command(&config);
            let out = Command::new("/bin/sh")
                .arg("-c")
                .arg(&remote.command)
                .env("HOME", home.path())
                .output()
                .unwrap();
            let stderr = String::from_utf8_lossy(&out.stderr);
            assert!(!out.status.success(), "symlinked root must fail");
            assert!(!marker.exists(), "must not execute through symlinked root");
            assert!(stderr.contains(BOOTSTRAP_EXEC), "{stderr}");
            let err = ssh_errors::classify_bootstrap("devbox", &stderr);
            assert_eq!(err.code.as_deref(), Some(AGENT_INSTALL));
            assert!(
                err.message.contains("must not be a symbolic link")
                    && !err.message.contains("gitlane-install:"),
                "{}",
                err.message
            );
        }
    }
}
