//! Prebuilt repository shapes: a squash range, a merged feature, a
//! modify/delete pair, a merge conflict, a seeded clone, and a stash seed.

use super::*;

pub(in crate::git::write::tests) fn tip_range_for_squash(tag: &str) -> (TempRepo, String, String) {
    let (repo, base) = repo_with_base_commit(tag);
    let r = git2::Repository::open(&repo.0).expect("open squash fixture repo");
    git2_commit_files(&r, &[("f.txt", b"one\n")], "one");
    let tip = git2_commit_files(&r, &[("f.txt", b"two\n")], "two");
    (repo, base, tip.to_string())
}

/// Build `base ─ main work ─ M` on `main` where `M` merges a `feature` branch
/// that added `feature.txt` (so `M`'s first parent is the mainline commit with
/// `main.txt`). Returns the repo and the merge commit's sha.
pub(in crate::git::write::tests) fn repo_with_merged_feature(tag: &str) -> (TempRepo, String) {
    let repo = TempRepo::new(tag);
    let r = git2_init_configured(&repo.0, "main", "GitLane Test", "gitlane@example.test");
    let base_oid = git2_commit_files(&r, &[("base.txt", b"base\n")], "base");
    let base_commit = r.find_commit(base_oid).expect("find base commit");
    r.branch("feature", &base_commit, false)
        .expect("create feature branch");

    // Commit on feature branch without shelling out.
    let sig = r.signature().expect("read signature");
    let feature_oid = {
        let mut idx = r.index().expect("open index");
        std::fs::write(repo.0.join("feature.txt"), b"feature\n").expect("write feature.txt");
        idx.add_path(std::path::Path::new("feature.txt"))
            .expect("add feature.txt");
        let tree_id = idx.write_tree().expect("write feature tree");
        let tree = r.find_tree(tree_id).expect("find feature tree");
        r.commit(
            Some("refs/heads/feature"),
            &sig,
            &sig,
            "feature work",
            &tree,
            &[&base_commit],
        )
        .expect("commit feature work")
    };
    let feature_commit = r.find_commit(feature_oid).expect("find feature commit");

    // Reset index/workdir back to base, then commit main.txt on main.
    let _ = std::fs::remove_file(repo.0.join("feature.txt"));
    r.reset(base_commit.as_object(), git2::ResetType::Hard, None)
        .expect("reset to base");
    let main_oid = git2_commit_files(&r, &[("main.txt", b"main\n")], "main work");
    let main_commit = r.find_commit(main_oid).expect("find main commit");

    // Write merge commit M with both base.txt, main.txt, and feature.txt.
    std::fs::write(repo.0.join("feature.txt"), b"feature\n").expect("write merged feature.txt");
    let mut idx = r.index().expect("open index");
    idx.add_path(std::path::Path::new("feature.txt"))
        .expect("stage merged feature.txt");
    idx.write().expect("write merged index");
    let merge_tree = r
        .find_tree(idx.write_tree().expect("write merge tree"))
        .expect("find merge tree");
    let merge_oid = r
        .commit(
            Some("HEAD"),
            &sig,
            &sig,
            "Merge branch 'feature'",
            &merge_tree,
            &[&main_commit, &feature_commit],
        )
        .expect("create merge commit");
    (repo, merge_oid.to_string())
}

/// Build a modify/delete conflict: `base` committed, then HEAD modifies the
/// file while the merged branch deletes it. Returns the repo with the merge
/// stopped on the conflict (stage 2 = ours present, stage 3 = theirs absent).
pub(in crate::git::write::tests) fn modify_delete_repo(tag: &str) -> TempRepo {
    let repo = TempRepo::new(tag);
    {
        let r = git2_init_configured(&repo.0, "main", "T", "t@t.t");
        let base_oid = git2_commit_files(&r, &[("f.txt", b"base\n")], "base");
        let base_commit = r.find_commit(base_oid).expect("find base commit");
        let sig = r.signature().expect("read signature");

        // Branch `other` deletes f.txt (empty tree).
        let empty_tree_id = r
            .treebuilder(None)
            .expect("create empty tree builder")
            .write()
            .expect("write empty tree");
        let empty_tree = r.find_tree(empty_tree_id).expect("find empty tree");
        r.commit(
            Some("refs/heads/other"),
            &sig,
            &sig,
            "delete",
            &empty_tree,
            &[&base_commit],
        )
        .expect("commit delete on other");

        // `main` modifies f.txt.
        git2_commit_files(&r, &[("f.txt", b"ours-modified\n")], "modify");
    }

    // Let real `git merge` stop on the modify/delete conflict so index stages
    // and MERGE_HEAD match CLI behavior identically.
    let _ = repo.git(&["merge", "other"]);
    repo
}

/// Build a content conflict: `base` committed, then `other` and `main` change
/// the same line. Returns the repo with the merge stopped on the conflict.
pub(in crate::git::write::tests) fn merge_conflict_repo(tag: &str) -> TempRepo {
    let repo = TempRepo::new(tag);
    {
        let r = git2_init_configured(&repo.0, "main", "T", "t@t.t");
        let base_oid = git2_commit_files(&r, &[("f.txt", b"line1\nbase\nline3\n")], "base");
        let base_commit = r.find_commit(base_oid).expect("find base commit");
        let sig = r.signature().expect("read signature");

        // Branch `other` writes "theirs".
        let theirs_blob = r
            .blob(b"line1\ntheirs\nline3\n")
            .expect("create theirs blob");
        let mut tb = r.treebuilder(None).expect("create theirs tree builder");
        tb.insert("f.txt", theirs_blob, 0o100_644)
            .expect("insert f.txt");
        let theirs_tree = r
            .find_tree(tb.write().expect("write theirs tree"))
            .expect("find theirs tree");
        r.commit(
            Some("refs/heads/other"),
            &sig,
            &sig,
            "theirs",
            &theirs_tree,
            &[&base_commit],
        )
        .expect("commit theirs on other");

        // `main` writes "ours".
        git2_commit_files(&r, &[("f.txt", b"line1\nours\nline3\n")], "ours");
    }

    // Let real `git merge` stop on the content conflict in f.txt.
    let _ = repo.git(&["merge", "other"]);
    repo
}

pub(in crate::git::write::tests) fn remote_url(repo: &TempRepo, args: &[&str]) -> String {
    let out = repo.git(args);
    assert!(out.status.success(), "git {args:?} failed");
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// Shared fixture for the pull tests: a seed repo with one commit on `main`
/// and a local clone of it. Returned as (root, seed, clone) — `root` owns the
/// parent temp dir, the other two wrap its subdirectories (their Drop is a
/// no-op after root's cleanup, which `remove_dir_all` tolerates).
pub(in crate::git::write::tests) fn seed_and_clone(tag: &str) -> (TempRepo, TempRepo, TempRepo) {
    let root = TempRepo::new(tag);
    let seed_dir = root.0.join("seed");
    let clone_dir = root.0.join("clone");

    std::fs::create_dir_all(&seed_dir).expect("create seed dir");
    let r = git2_init_configured(&seed_dir, "main", "GitLane Test", "gitlane@example.test");
    git2_commit_files(&r, &[("file.txt", b"v1\n")], "seed");
    drop(r);
    let seed = TempRepo(seed_dir);

    let clone_out = Command::new("git")
        .args([
            "clone",
            "-q",
            seed.path(),
            clone_dir.to_str().expect("utf-8"),
        ])
        .output()
        .expect("git clone launches");
    assert!(
        clone_out.status.success(),
        "clone failed\nstderr:\n{}",
        String::from_utf8_lossy(&clone_out.stderr)
    );
    (root, seed, TempRepo(clone_dir))
}

/// A repo with one commit of `f.txt`, ready for stash churn (GL-117 tests).
pub(in crate::git::write::tests) fn stash_seed_repo(tag: &str) -> TempRepo {
    let repo = TempRepo::new(tag);
    let r = git2_init_configured(&repo.0, "main", "T", "t@t.t");
    git2_commit_files(&r, &[("f.txt", b"base\n")], "base");
    repo
}
