//! `config_env` tests: the open decision here; the end-to-end scenarios (which
//! need their own process environment) in [`scenarios`].

use std::ffi::OsString;

use super::{ACROSS_FS_VAR, CONFIG_LOCATION_VARS, REDIRECT_VARS, opens_from_env};

#[cfg(unix)]
mod scenarios;

/// An environment holding exactly `vars`.
fn env(vars: &[(&str, &str)]) -> impl Fn(&str) -> Option<OsString> {
    let vars: Vec<(String, OsString)> = vars
        .iter()
        .map(|(k, v)| (k.to_string(), OsString::from(v)))
        .collect();
    move |key| vars.iter().find(|(k, _)| k == key).map(|(_, v)| v.clone())
}

#[test]
fn from_env_needs_a_config_location_and_no_redirect() {
    assert!(!opens_from_env(env(&[])));
    for key in CONFIG_LOCATION_VARS {
        assert!(
            opens_from_env(env(&[(key, "x")])),
            "{key} alone opens from env"
        );
    }
    for key in REDIRECT_VARS {
        assert!(
            !opens_from_env(env(&[("GIT_CONFIG_GLOBAL", "g"), (key, "x")])),
            "{key} must keep the open on plain discover"
        );
    }
    // Command-line style config injection is not something FROM_ENV reads.
    assert!(!opens_from_env(env(&[("GIT_CONFIG_COUNT", "1")])));
}

/// These cannot redirect an open of a named path, so they must not cost the
/// user their config override (the #670 fix).
#[test]
fn harmless_discovery_vars_keep_from_env() {
    for (key, value) in [
        ("GIT_DIR", "/elsewhere/.git"),
        ("GIT_CEILING_DIRECTORIES", "/home"),
        (ACROSS_FS_VAR, "1"),
        (ACROSS_FS_VAR, "false"),
    ] {
        assert!(
            opens_from_env(env(&[("GIT_CONFIG_GLOBAL", "g"), (key, value)])),
            "{key}={value} must not disable FROM_ENV"
        );
    }
}

/// libgit2 fails a FROM_ENV open on an across-filesystem value that is not a
/// boolean, so such a value keeps the open on plain discover.
#[test]
fn malformed_across_fs_falls_back_to_discover() {
    assert!(!opens_from_env(env(&[
        ("GIT_CONFIG_GLOBAL", "g"),
        (ACROSS_FS_VAR, "sometimes"),
    ])));
}
