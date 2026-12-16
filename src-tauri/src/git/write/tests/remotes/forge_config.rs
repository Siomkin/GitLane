//! Per-remote `.git/config` forge and Web URL override writes.

use super::super::support::*;

#[test]
fn set_remote_forge_config_writes_validates_and_clears_local_git_config() {
    let repo = TempRepo::new("remote-forge-config");
    repo.git_ok(&["init", "-q"]);
    repo.git_ok(&[
        "remote",
        "add",
        "origin",
        "ssh://git@git.example.com:2222/alice/acme-api.git",
    ]);

    crate::git::write::remotes::set_remote_forge_config(
        repo.path(),
        "origin",
        Some("gitea"),
        Some("https://git.example.com:3000/"),
    )
    .expect("valid forge + webUrl override writes cleanly");

    let remotes = crate::git::read::list_remotes(repo.path()).unwrap();
    assert_eq!(remotes.len(), 1);
    assert_eq!(remotes[0].forge_override.as_deref(), Some("gitea"));
    assert_eq!(
        remotes[0].web_url_override.as_deref(),
        Some("https://git.example.com:3000")
    );

    // Duplicate entries in `.git/config` are overwritten cleanly via `--replace-all`.
    repo.git_ok(&[
        "config",
        "--local",
        "--add",
        "remote.origin.gitlaneForge",
        "gitlab",
    ]);
    crate::git::write::remotes::set_remote_forge_config(
        repo.path(),
        "origin",
        Some("forgejo"),
        None,
    )
    .expect("duplicate keys should be replaced cleanly");
    assert_eq!(
        crate::git::read::list_remotes(repo.path()).unwrap()[0]
            .forge_override
            .as_deref(),
        Some("forgejo")
    );

    // Clearing both keys restores auto-detection cleanly and is idempotent.
    crate::git::write::remotes::set_remote_forge_config(repo.path(), "origin", None, None).unwrap();
    crate::git::write::remotes::set_remote_forge_config(repo.path(), "origin", None, None).unwrap();
    let cleared = crate::git::read::list_remotes(repo.path()).unwrap();
    assert_eq!(cleared[0].forge_override, None);
    assert_eq!(cleared[0].web_url_override, None);

    // Invalid inputs are rejected without mutating config.
    assert!(
        crate::git::write::remotes::set_remote_forge_config(
            repo.path(),
            "missing",
            Some("gitea"),
            None
        )
        .is_err()
    );
    assert!(
        crate::git::write::remotes::set_remote_forge_config(
            repo.path(),
            "origin",
            Some("invalid"),
            None
        )
        .is_err()
    );
    assert!(
        crate::git::write::remotes::set_remote_forge_config(
            repo.path(),
            "origin",
            Some("gitea"),
            Some("https://user:pass@git.example.com:3000")
        )
        .is_err()
    );
    assert!(
        crate::git::write::remotes::set_remote_forge_config(
            repo.path(),
            "origin",
            Some("gitea"),
            Some("ssh://git.example.com:2222")
        )
        .is_err()
    );
}
