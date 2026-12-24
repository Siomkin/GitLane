//! Renaming stashes via `stash_rename`.

use crate::git::write::stashes::rename::{drop_stash_entry_atomically, stash_rename};

use super::super::support::*;

fn commit_meta(repo: &TempRepo, oid: &str) -> (String, String, String, String) {
    let out = repo.git(&["log", "-1", "--format=%T%x1f%P%x1f%ct%x1f%s", oid]);
    assert!(out.status.success(), "git log failed for {oid}");
    let line = String::from_utf8_lossy(&out.stdout);
    let mut parts = line.trim_end_matches(['\r', '\n']).splitn(4, '\u{1f}');
    (
        parts.next().unwrap_or("").to_string(),
        parts.next().unwrap_or("").to_string(),
        parts.next().unwrap_or("").to_string(),
        parts.next().unwrap_or("").to_string(),
    )
}

#[test]
fn rename_default_wip_stash_and_named_stash() {
    let repo = stash_seed_repo("stash-rename-labels");

    // Create a default `WIP on main: ...` stash with tracked + untracked changes.
    std::fs::write(repo.0.join("f.txt"), b"changed\n").unwrap();
    std::fs::write(repo.0.join("untracked.txt"), b"brand new\n").unwrap();
    repo.git_ok(&["stash", "push", "--include-untracked", "-q"]);

    let before = stash_list(repo.path()).expect("list before").entries;
    assert_eq!(before.len(), 1);
    assert!(
        before[0].message.starts_with("WIP on main: "),
        "expected default WIP label, got: {}",
        before[0].message
    );
    let (tree_before, parents_before, ct_before, _) = commit_meta(&repo, &before[0].oid);
    assert_eq!(
        parents_before.split_whitespace().count(),
        3,
        "stash with untracked file must have 3 parents"
    );

    // Rename default WIP stash -> `On main: login refactor`.
    stash_rename(repo.path(), &before[0].oid, "login refactor").expect("rename default stash");
    let after = stash_list(repo.path())
        .expect("list after first rename")
        .entries;
    assert_eq!(after.len(), 1);
    assert_eq!(after[0].message, "On main: login refactor");
    let (tree_after, parents_after, ct_after, _) = commit_meta(&repo, &after[0].oid);
    assert_eq!(tree_after, tree_before, "tree must be unchanged");
    assert_eq!(
        parents_after, parents_before,
        "all parents including untracked 3rd parent must be unchanged"
    );
    assert_eq!(ct_after, ct_before, "%ct must be unchanged");

    // Rename the already-named stash again -> `On main: login refactor v2`.
    let named_oid = after[0].oid.clone();
    stash_rename(repo.path(), &named_oid, "login refactor v2").expect("rename named stash");
    let after_second = stash_list(repo.path())
        .expect("list after second rename")
        .entries;
    assert_eq!(after_second.len(), 1);
    assert_eq!(after_second[0].message, "On main: login refactor v2");

    // Applying after rename restores both tracked and untracked files.
    stash_apply(repo.path(), &after_second[0].oid).expect("apply renamed stash");
    assert_eq!(
        std::fs::read_to_string(repo.0.join("f.txt")).unwrap(),
        "changed\n"
    );
    assert_eq!(
        std::fs::read_to_string(repo.0.join("untracked.txt")).unwrap(),
        "brand new\n"
    );
}

#[test]
fn rename_oldest_moves_it_to_top_without_changing_count() {
    let repo = stash_seed_repo("stash-rename-order");

    std::fs::write(repo.0.join("f.txt"), b"first\n").unwrap();
    repo.git_ok(&["stash", "push", "-qm", "first"]);
    let oldest_oid = stash_list(repo.path()).expect("list").entries[0]
        .oid
        .clone();

    std::fs::write(repo.0.join("f.txt"), b"second\n").unwrap();
    repo.git_ok(&["stash", "push", "-qm", "second"]);

    std::fs::write(repo.0.join("f.txt"), b"third\n").unwrap();
    repo.git_ok(&["stash", "push", "-qm", "third"]);

    stash_rename(repo.path(), &oldest_oid, "oldest renamed").expect("rename oldest");
    let entries = stash_list(repo.path()).expect("list after").entries;
    assert_eq!(entries.len(), 3, "stash count must not change");
    assert_eq!(entries[0].index, 0);
    assert_eq!(entries[0].message, "On main: oldest renamed");
    assert_eq!(entries[1].message, "On main: third");
    assert_eq!(entries[2].message, "On main: second");
}

#[test]
fn rename_handles_option_like_name_and_newlines() {
    let repo = stash_seed_repo("stash-rename-sanitise");

    std::fs::write(repo.0.join("f.txt"), b"a\n").unwrap();
    repo.git_ok(&["stash", "push", "-qm", "initial"]);
    let oid = stash_list(repo.path()).expect("list").entries[0]
        .oid
        .clone();

    stash_rename(repo.path(), &oid, "--all").expect("option-like name stored literally");
    let entries = stash_list(repo.path()).expect("list after --all").entries;
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].message, "On main: --all");

    let oid2 = entries[0].oid.clone();
    stash_rename(repo.path(), &oid2, "  line one\r\nline two\nline three  ")
        .expect("newlines collapsed and trimmed");
    let entries2 = stash_list(repo.path()).expect("list after newline").entries;
    assert_eq!(entries2.len(), 1);
    assert_eq!(entries2[0].message, "On main: line one line two line three");

    // Unchanged subject is a no-op (oid does not change).
    let oid3 = entries2[0].oid.clone();
    stash_rename(repo.path(), &oid3, "line one line two line three").expect("unchanged no-op");
    let entries3 = stash_list(repo.path()).expect("list after noop").entries;
    assert_eq!(entries3[0].oid, oid3);
}

#[test]
fn rename_rejects_unknown_oid_and_empty_name_without_touching_stashes() {
    let repo = stash_seed_repo("stash-rename-errors");

    std::fs::write(repo.0.join("f.txt"), b"keep\n").unwrap();
    repo.git_ok(&["stash", "push", "-qm", "keep me"]);
    let existing = stash_list(repo.path()).expect("list").entries;
    assert_eq!(existing.len(), 1);

    let err_missing = stash_rename(
        repo.path(),
        "0000000000000000000000000000000000000000",
        "renamed",
    )
    .expect_err("unknown oid must fail");
    assert!(
        err_missing.contains("no longer exists"),
        "expected missing stash error, got: {err_missing}"
    );

    let err_empty =
        stash_rename(repo.path(), &existing[0].oid, "   \n\t  ").expect_err("empty name must fail");
    assert!(
        err_empty.to_ascii_lowercase().contains("empty"),
        "expected empty name error, got: {err_empty}"
    );

    let after = stash_list(repo.path()).expect("list after errors").entries;
    assert_eq!(after.len(), 1);
    assert_eq!(after[0].oid, existing[0].oid);
    assert_eq!(after[0].message, "On main: keep me");
}

#[test]
fn rename_identical_stashes_to_same_label_keeps_both_entries() {
    // Regression for P2: two stashes with identical tree, parents, identity,
    // and timestamp renamed to the same label must still produce two distinct
    // reflog entries instead of collapsing into one.
    let repo = stash_seed_repo("stash-rename-identical");
    let fixed_date = "2026-04-10T12:00:00+00:00";
    let env_args = [
        ("GIT_AUTHOR_DATE", fixed_date),
        ("GIT_COMMITTER_DATE", fixed_date),
    ];

    // Push first stash with fixed timestamp and label "same".
    std::fs::write(repo.0.join("f.txt"), b"identical\n").unwrap();
    let status1 = std::process::Command::new("git")
        .args(["-C", repo.path(), "stash", "push", "-qm", "same"])
        .envs(env_args)
        .status()
        .expect("git stash 1");
    assert!(status1.success());

    // Push second stash with identical content/timestamp and default WIP label.
    std::fs::write(repo.0.join("f.txt"), b"identical\n").unwrap();
    let status2 = std::process::Command::new("git")
        .args(["-C", repo.path(), "stash", "push", "-q"])
        .envs(env_args)
        .status()
        .expect("git stash 2");
    assert!(status2.success());

    // Ensure the already-named "same" stash is at refs/stash (stash@{0}) by
    // pushing a third? No: rename the older "same" first or push WIP first then
    // "same" at stash@{0}. Let's verify the exact collision order: stash@{0} is
    // already `On main: same`, stash@{1} is `WIP on main: ...`.
    let entries_before = stash_list(repo.path()).expect("list").entries;
    assert_eq!(entries_before.len(), 2);
    // Drop both and recreate in exact collision order: WIP first (stash@{1}),
    // named "same" second (stash@{0}).
    repo.git_ok(&["stash", "clear"]);

    std::fs::write(repo.0.join("f.txt"), b"identical\n").unwrap();
    assert!(
        std::process::Command::new("git")
            .args(["-C", repo.path(), "stash", "push", "-q"])
            .envs(env_args)
            .status()
            .unwrap()
            .success()
    );
    std::fs::write(repo.0.join("f.txt"), b"identical\n").unwrap();
    assert!(
        std::process::Command::new("git")
            .args(["-C", repo.path(), "stash", "push", "-qm", "same"])
            .envs(env_args)
            .status()
            .unwrap()
            .success()
    );

    let before = stash_list(repo.path()).expect("list before").entries;
    assert_eq!(before.len(), 2);
    assert_eq!(before[0].message, "On main: same");
    assert!(before[1].message.starts_with("WIP on main: "));
    let (tree_before, parents_before, ct_before, _) = commit_meta(&repo, &before[1].oid);

    stash_rename(repo.path(), &before[1].oid, "same").expect("rename identical stash");

    let after = stash_list(repo.path()).expect("list after").entries;
    assert_eq!(after.len(), 2, "must not shrink stash list from 2 to 1");
    assert_eq!(after[0].message, "On main: same");
    assert_eq!(after[1].message, "On main: same");
    assert_ne!(after[0].oid, after[1].oid);
    let (tree_after, parents_after, ct_after, _) = commit_meta(&repo, &after[0].oid);
    assert_eq!(tree_after, tree_before);
    assert_eq!(parents_after, parents_before);
    assert_eq!(ct_after, ct_before);
}

#[test]
fn atomic_drop_survives_concurrent_push_and_refuses_under_lock_contention() {
    // Regression for P1: an out-of-band stash push shifting indices must never
    // cause cleanup to drop an unrelated stash, and a held refs/stash.lock must
    // abort cleanly instead of racing.
    let repo = stash_seed_repo("stash-rename-atomic-drop");

    std::fs::write(repo.0.join("f.txt"), b"first\n").unwrap();
    repo.git_ok(&["stash", "push", "-qm", "first"]);
    let first_oid = stash_list(repo.path()).expect("list").entries[0]
        .oid
        .clone();

    std::fs::write(repo.0.join("f.txt"), b"second\n").unwrap();
    repo.git_ok(&["stash", "push", "-qm", "second"]);

    // Simulate a concurrent terminal push arriving before cleanup runs.
    std::fs::write(repo.0.join("f.txt"), b"concurrent\n").unwrap();
    repo.git_ok(&["stash", "push", "-qm", "concurrent"]);

    let common_dir = repo.0.join(".git");
    let second_oid = stash_list(repo.path()).expect("list").entries[1]
        .oid
        .clone();

    // If the replacement entry was dropped externally before cleanup acquires
    // the lock, atomic drop must refuse and keep the original stash intact.
    let err_missing_replacement = drop_stash_entry_atomically(
        &common_dir,
        &first_oid,
        "0000000000000000000000000000000000000000",
    )
    .expect_err("missing replacement must abort cleanup");
    assert!(
        err_missing_replacement.contains("no longer in the reflog"),
        "got: {err_missing_replacement}"
    );
    assert_eq!(stash_list(repo.path()).expect("list").entries.len(), 3);

    // Held refs/stash.lock must refuse cleanly and leave all 3 stashes intact.
    let lock_path = common_dir.join("refs").join("stash.lock");
    std::fs::write(&lock_path, b"").unwrap();
    let err = drop_stash_entry_atomically(&common_dir, &first_oid, &second_oid)
        .expect_err("held refs/stash.lock must block atomic drop");
    assert!(err.contains("stash.lock"), "got: {err}");
    std::fs::remove_file(&lock_path).unwrap();
    assert_eq!(stash_list(repo.path()).expect("list").entries.len(), 3);

    // Once unlocked with the replacement verified in the reflog, atomic drop
    // removes ONLY `first_oid` regardless of shifted indices.
    drop_stash_entry_atomically(&common_dir, &first_oid, &second_oid)
        .expect("atomic drop succeeds");
    let remaining = stash_list(repo.path()).expect("list after drop").entries;
    assert_eq!(remaining.len(), 2);
    assert_eq!(remaining[0].message, "On main: concurrent");
    assert_eq!(remaining[1].message, "On main: second");
}

#[test]
fn rename_identical_stashes_separated_by_unrelated_stash_keeps_unique_oids() {
    // Regression for P2: checking candidate OIDs against the entire reflog (not
    // just the tip) guarantees two identical stashes renamed to the same label
    // with an unrelated stash between them never share an OID.
    let repo = stash_seed_repo("stash-rename-non-tip-collision");
    let fixed_date = "2026-04-10T12:00:00+00:00";
    let env_args = [
        ("GIT_AUTHOR_DATE", fixed_date),
        ("GIT_COMMITTER_DATE", fixed_date),
    ];

    // Stash 1 (oldest): already named "same".
    std::fs::write(repo.0.join("f.txt"), b"identical\n").unwrap();
    assert!(
        std::process::Command::new("git")
            .args(["-C", repo.path(), "stash", "push", "-qm", "same"])
            .envs(env_args)
            .status()
            .unwrap()
            .success()
    );

    // Stash 2 (middle): identical content/timestamp, default WIP label.
    std::fs::write(repo.0.join("f.txt"), b"identical\n").unwrap();
    assert!(
        std::process::Command::new("git")
            .args(["-C", repo.path(), "stash", "push", "-q"])
            .envs(env_args)
            .status()
            .unwrap()
            .success()
    );

    // Stash 3 (tip): unrelated stash so stash 1 is NOT at refs/stash tip.
    std::fs::write(repo.0.join("f.txt"), b"unrelated\n").unwrap();
    repo.git_ok(&["stash", "push", "-qm", "unrelated"]);

    let before = stash_list(repo.path()).expect("list before").entries;
    assert_eq!(before.len(), 3);
    let middle_oid = before[1].oid.clone();

    stash_rename(repo.path(), &middle_oid, "same").expect("rename middle stash to same");

    let after = stash_list(repo.path()).expect("list after").entries;
    assert_eq!(after.len(), 3);
    let unique_oids: std::collections::HashSet<&str> =
        after.iter().map(|entry| entry.oid.as_str()).collect();
    assert_eq!(
        unique_oids.len(),
        3,
        "every stash row must have a distinct OID: {after:?}"
    );
}

#[cfg(unix)]
#[test]
fn rename_preserves_group_writable_reflog_permissions() {
    use std::os::unix::fs::PermissionsExt;

    let repo = stash_seed_repo("stash-rename-perms");
    std::fs::write(repo.0.join("f.txt"), b"shared\n").unwrap();
    repo.git_ok(&["stash", "push", "-qm", "shared"]);

    let log_path = repo.0.join(".git").join("logs").join("refs").join("stash");
    std::fs::set_permissions(&log_path, std::fs::Permissions::from_mode(0o664))
        .expect("set 0664 on stash reflog");
    assert_eq!(
        std::fs::metadata(&log_path).unwrap().permissions().mode() & 0o777,
        0o664
    );

    let oid = stash_list(repo.path()).expect("list").entries[0]
        .oid
        .clone();
    stash_rename(repo.path(), &oid, "shared renamed").expect("rename succeeds");

    let mode_after = std::fs::metadata(&log_path).unwrap().permissions().mode() & 0o777;
    assert_eq!(
        mode_after, 0o664,
        "stash reflog mode must be preserved after rename"
    );
}
