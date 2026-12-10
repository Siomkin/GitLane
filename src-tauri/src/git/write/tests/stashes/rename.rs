//! Renaming stashes via `stash_rename`.

use crate::git::write::stash_rename::stash_rename;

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
