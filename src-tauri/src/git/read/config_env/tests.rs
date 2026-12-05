//! `config_env` tests: the open decision here; the end-to-end scenarios (which
//! need their own process environment) in [`scenarios`].

use super::{CONFIG_LOCATION_VARS, REDIRECT_VARS, opens_from_env};

#[cfg(unix)]
mod scenarios;

#[test]
fn from_env_needs_a_config_location_and_no_redirect() {
    assert!(!opens_from_env(|_| false));
    for key in CONFIG_LOCATION_VARS {
        assert!(opens_from_env(|k| k == *key), "{key} alone opens from env");
    }
    for key in REDIRECT_VARS {
        assert!(
            !opens_from_env(|k| k == "GIT_CONFIG_GLOBAL" || k == *key),
            "{key} must keep the open on plain discover"
        );
    }
    // Command-line style config injection is not something FROM_ENV reads.
    assert!(!opens_from_env(|k| k == "GIT_CONFIG_COUNT"));
}
