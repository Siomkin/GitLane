//! Renaming a stash where refs live in reftable, without a reflog file.

use crate::git::write::stashes::rename::stash_rename;

use super::super::support::*;

#[test]
fn rename_in_a_reftable_repository_replaces_the_old_entry() {
    let repo = TempRepo::new("stash-rename-reftable");
    if !repo
        .git(&["init", "-q", "-b", "main", "--ref-format=reftable"])
        .status
        .success()
    {
        eprintln!("skipped: this git has no reftable support (needs 2.45)");
        return;
    }
    repo.git_ok(&["config", "user.email", "t@t.t"]);
    repo.git_ok(&["config", "user.name", "T"]);
    repo.git_ok(&["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.0.join("f.txt"), b"base\n").unwrap();
    repo.git_ok(&["add", "f.txt"]);
    repo.git_ok(&["commit", "-qm", "base"]);
    for name in ["first", "second"] {
        std::fs::write(repo.0.join("f.txt"), name).unwrap();
        repo.git_ok(&["stash", "push", "-q", "-m", name]);
    }
    let first = stash_list(repo.path()).unwrap().entries[1].oid.clone();

    stash_rename(repo.path(), &first, "renamed").expect("rename on reftable");

    let messages: Vec<String> = stash_list(repo.path())
        .unwrap()
        .entries
        .into_iter()
        .map(|entry| entry.message)
        .collect();
    assert_eq!(messages, ["On main: renamed", "On main: second"]);
}
