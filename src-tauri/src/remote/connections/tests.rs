use super::*;

struct TempDir(PathBuf);

impl TempDir {
    fn new(tag: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("gitlane-conn-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        TempDir(dir)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn conn(name: &str, host: &str, user: Option<&str>, port: Option<u16>) -> SshConnection {
    SshConnection {
        name: name.into(),
        host: host.into(),
        user: user.map(str::to_string),
        port,
        identity_file: None,
        env: Vec::new(),
        init_command: None,
    }
}

fn env_var(key: &str, value: &str) -> SshEnvVar {
    SshEnvVar {
        key: key.into(),
        value: value.into(),
    }
}

#[test]
fn origins_are_normalised_through_the_locator() {
    assert_eq!(
        origin_of(&conn("w", "build.example", Some("me"), Some(2222))).unwrap(),
        "ssh://me@build.example:2222"
    );
    assert_eq!(
        origin_of(&conn("d", "devbox", None, None)).unwrap(),
        "ssh://devbox"
    );
    assert!(origin_of(&conn("x", "-oProxyCommand=x", None, None)).is_err());
}

#[test]
fn a_key_path_must_be_an_existing_file_that_cannot_read_as_an_option() {
    let tmp = TempDir::new("key");
    std::fs::create_dir_all(&tmp.0).unwrap();
    let key = tmp.0.join("id_test");
    std::fs::write(&key, "k").unwrap();
    assert!(identity_path("-oProxyCommand=x").is_err());
    assert!(identity_path("keys/id").is_err());
    assert!(identity_path(tmp.0.join("missing").to_str().unwrap()).is_err());
    assert_eq!(
        identity_path(key.to_str().unwrap()).unwrap(),
        key.to_str().unwrap()
    );
}

#[test]
fn the_form_key_wins_over_the_saved_one_and_no_key_means_no_arguments() {
    let tmp = TempDir::new("keyargs");
    let dir = tmp.0.as_path();
    std::fs::create_dir_all(dir).unwrap();
    let (saved, form) = (dir.join("id_saved"), dir.join("id_form"));
    std::fs::write(&saved, "k").unwrap();
    std::fs::write(&form, "k").unwrap();
    let args = |form_key: Option<&std::path::Path>| {
        key_args(
            dir,
            "ssh://devbox",
            form_key.map(|p| p.to_string_lossy().into()),
        )
        .unwrap()
    };
    assert!(args(None).is_empty());

    let mut saved_conn = conn("d", "devbox", None, None);
    saved_conn.identity_file = Some(saved.to_string_lossy().into());
    save(dir, None, &saved_conn).unwrap();
    assert_eq!(
        args(None),
        ["-i", saved.to_str().unwrap(), "-o", "IdentitiesOnly=yes"]
    );
    assert_eq!(args(Some(&form))[1], form.to_str().unwrap());
    assert_eq!(
        args(Some(std::path::Path::new("  ")))[1],
        saved.to_str().unwrap()
    );
}

#[test]
fn a_home_relative_key_is_expanded() {
    let Some(home) = home_dir() else { return };
    let Some(existing) = std::fs::read_dir(&home)
        .ok()
        .and_then(|mut d| d.find_map(|e| e.ok().filter(|e| e.path().is_file())))
    else {
        return;
    };
    let name = existing.file_name().into_string().unwrap();
    let expanded = identity_path(&format!("~/{name}")).unwrap();
    assert_eq!(expanded, home.join(&name).to_string_lossy());
}

#[test]
fn saving_round_trips_edits_and_refuses_a_second_connection_for_one_origin() {
    let tmp = TempDir::new("save");
    let dir = tmp.0.as_path();
    assert!(load(dir).is_empty());

    std::fs::create_dir_all(dir).unwrap();
    let key = dir.join("work_key");
    std::fs::write(&key, "k").unwrap();
    let mut work = conn("Work laptop", "build.example", Some("me"), None);
    work.identity_file = Some(format!(" {} ", key.display()));
    let saved = save(dir, None, &work).unwrap();
    assert_eq!(saved[0].identity_file.as_deref(), key.to_str());

    let err = save(dir, None, &conn("Again", "build.example", Some("me"), None)).unwrap_err();
    assert!(err.contains("Work laptop"), "{err}");

    // Editing the same origin replaces it rather than duplicating.
    let renamed = save(
        dir,
        Some("ssh://me@build.example"),
        &conn("Build box", "build.example", Some("me"), None),
    )
    .unwrap();
    assert_eq!(renamed.len(), 1);
    assert_eq!(
        for_origin(dir, "ssh://me@build.example").unwrap().name,
        "Build box"
    );

    assert!(delete(dir, "ssh://me@build.example").unwrap().is_empty());
}

#[test]
fn blank_names_and_port_zero_are_refused() {
    assert!(validate(&conn("  ", "devbox", None, None)).is_err());
    assert!(validate(&conn("d", "devbox", None, Some(0))).is_err());
}

#[test]
fn adding_a_connection_keeps_an_entry_this_version_cannot_parse() {
    let tmp = TempDir::new("keep");
    let dir = tmp.0.as_path();
    std::fs::create_dir_all(dir).unwrap();
    let odd = conn("Odd", "-not-a-host", None, None);
    std::fs::write(dir.join(FILE), serde_json::to_vec(&vec![odd]).unwrap()).unwrap();
    let saved = save(dir, None, &conn("Devbox", "devbox", None, None)).unwrap();
    assert_eq!(saved.len(), 2);
}

#[test]
fn legacy_json_without_env_or_init_command_loads_cleanly() {
    let tmp = TempDir::new("legacy");
    let dir = tmp.0.as_path();
    std::fs::create_dir_all(dir).unwrap();
    let legacy = r#"[{"name":"Old","host":"devbox","user":"me","port":2222,"identityFile":null}]"#;
    std::fs::write(dir.join(FILE), legacy).unwrap();
    let loaded = load(dir);
    assert_eq!(loaded.len(), 1);
    assert_eq!(loaded[0].name, "Old");
    assert!(loaded[0].env.is_empty());
    assert!(loaded[0].init_command.is_none());
}

#[test]
fn case_sensitive_proxy_vars_coexist_and_whitespace_init_trims_to_none() {
    let mut c = conn("Proxy", "devbox", None, None);
    c.env = vec![
        env_var("http_proxy", "http://127.0.0.1:7890"),
        env_var("HTTP_PROXY", "http://127.0.0.1:7891"),
        env_var("_CUSTOM_2", "a b 'c' $d"),
    ];
    c.init_command = Some("   \n\t  ".into());
    let clean = validate(&c).unwrap();
    assert_eq!(clean.env.len(), 3);
    assert_eq!(clean.env[0].key, "http_proxy");
    assert_eq!(clean.env[1].key, "HTTP_PROXY");
    assert!(clean.init_command.is_none());

    // Non-empty init command is trimmed but preserves internal newlines.
    c.init_command = Some("  . /etc/proxy.sh\nexport FOO=1  ".into());
    let clean = validate(&c).unwrap();
    assert_eq!(
        clean.init_command.as_deref(),
        Some(". /etc/proxy.sh\nexport FOO=1")
    );
}

#[test]
fn invalid_or_duplicate_env_keys_and_forbidden_chars_are_rejected() {
    for bad_key in ["", "1BAD", "FOO-BAR", " FOO", "FOO ", "FOO=1", "FOO;id"] {
        let err = validate_launch_config(&[env_var(bad_key, "x")], None).unwrap_err();
        assert!(!err.is_empty(), "key {bad_key:?} should fail");
    }
    let dup = validate_launch_config(&[env_var("FOO", "1"), env_var("FOO", "2")], None);
    assert!(dup.is_err(), "exact duplicate key must fail");

    for bad_val in ["a\nb", "a\rb", "a\0b"] {
        assert!(
            validate_launch_config(&[env_var("FOO", bad_val)], None).is_err(),
            "value {bad_val:?} must fail"
        );
    }
    assert!(
        validate_launch_config(&[], Some("echo hi\0bad")).is_err(),
        "NUL in init command must fail"
    );
}

#[test]
fn env_and_init_size_caps_are_enforced() {
    let too_many: Vec<SshEnvVar> = (0..=MAX_ENV_VARS)
        .map(|i| env_var(&format!("V_{i}"), "1"))
        .collect();
    assert!(validate_launch_config(&too_many, None).is_err());

    let long_key = "A".repeat(MAX_ENV_KEY_BYTES + 1);
    assert!(validate_launch_config(&[env_var(&long_key, "1")], None).is_err());

    let long_val = "x".repeat(MAX_ENV_VALUE_BYTES + 1);
    assert!(validate_launch_config(&[env_var("FOO", &long_val)], None).is_err());

    let long_init = "x".repeat(MAX_INIT_COMMAND_BYTES + 1);
    assert!(validate_launch_config(&[], Some(&long_init)).is_err());

    // Individual values under 4 KiB each, but combined base64 remote command exceeds 24 KiB.
    let big_env: Vec<SshEnvVar> = (0..8)
        .map(|i| env_var(&format!("BIG_{i}"), &"x".repeat(3000)))
        .collect();
    assert!(validate_launch_config(&big_env, None).is_err());
}

#[test]
fn launch_config_loads_saved_env_and_defaults_empty_for_unsaved() {
    let tmp = TempDir::new("launchcfg");
    let dir = tmp.0.as_path();
    assert_eq!(
        launch_config(dir, "ssh://devbox").unwrap(),
        LaunchConfig::default()
    );

    let mut c = conn("Dev", "devbox", None, None);
    c.env = vec![env_var("https_proxy", "http://127.0.0.1:7890")];
    c.init_command = Some("eval \"$(setproxy)\"".into());
    save(dir, None, &c).unwrap();

    let cfg = launch_config(dir, "ssh://devbox").unwrap();
    assert_eq!(cfg.env, c.env);
    assert_eq!(cfg.init_command, c.init_command);
}

#[cfg(unix)]
#[test]
fn saved_connections_file_is_written_owner_only() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = TempDir::new("mode600");
    let dir = tmp.0.as_path();
    std::fs::create_dir_all(dir).unwrap();
    // A world-readable file from elsewhere must be tightened by the next save.
    std::fs::write(dir.join(FILE), "[]").unwrap();
    std::fs::set_permissions(dir.join(FILE), std::fs::Permissions::from_mode(0o644)).unwrap();

    save(dir, None, &conn("Devbox", "devbox", None, None)).unwrap();
    let mode = std::fs::metadata(dir.join(FILE))
        .unwrap()
        .permissions()
        .mode()
        & 0o777;
    assert_eq!(mode, 0o600, "ssh-connections.json must be owner-only");
}

#[test]
fn a_damaged_file_is_never_overwritten() {
    let tmp = TempDir::new("damaged");
    let dir = tmp.0.as_path();
    std::fs::create_dir_all(dir).unwrap();
    let damaged = r#"[{"name":"Work","host":"devbox"},"#;
    std::fs::write(dir.join(FILE), damaged).unwrap();

    let saved = save(dir, None, &conn("New", "other.example", None, None));
    let deleted = delete(dir, "ssh://devbox");
    assert_eq!(std::fs::read_to_string(dir.join(FILE)).unwrap(), damaged);
    for error in [saved.unwrap_err(), deleted.unwrap_err()] {
        assert!(error.contains(FILE), "{error}");
    }
    // Listing and connecting stay tolerant.
    assert!(load(dir).is_empty());
    assert_eq!(std::fs::read_to_string(dir.join(FILE)).unwrap(), damaged);
}
