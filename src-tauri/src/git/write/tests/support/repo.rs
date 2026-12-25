//! The temporary repository every write-path test builds on: creating one,
//! running git in it, and the small reads the assertions use.
//!
//! Fixture setup and read-only queries (`rev_parse`, `index_entries`) use
//! in-process `git2` where equivalent so hundreds of tests avoid spawning
//! thousands of `git` subprocesses during setup while still testing production
//! `git::write::*` operations against the real `git` CLI.

use super::*;

/// A throwaway temp directory that cleans itself up on drop — keeps the test
/// dependency-free (no `tempfile` dev-dep) while never leaking dirs.
pub(in crate::git::write::tests) struct TempRepo(pub(in crate::git::write::tests) PathBuf);

impl TempRepo {
    pub(in crate::git::write::tests) fn new(tag: &str) -> Self {
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("gitlane-{tag}-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("create temp test repo dir");
        TempRepo(dir)
    }
    pub(in crate::git::write::tests) fn path(&self) -> &str {
        self.0.to_str().expect("temp repo path is valid utf-8")
    }
    pub(in crate::git::write::tests) fn git(&self, args: &[&str]) -> std::process::Output {
        Command::new("git")
            .arg("-C")
            .arg(&self.0)
            .args(args)
            .output()
            .expect("git launches in tests")
    }
    pub(in crate::git::write::tests) fn git_ok(&self, args: &[&str]) {
        if try_git2_setup(&self.0, args) {
            return;
        }
        let out = self.git(args);
        assert!(
            out.status.success(),
            "git {:?} failed\nstdout:\n{}\nstderr:\n{}",
            args,
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr),
        );
    }
}

impl Drop for TempRepo {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Fast-path common hermetic test setup commands (`init`, `config`, `remote add`,
/// `add`, simple `commit`, `branch`) through in-process `git2` to avoid spawning
/// a subprocess per setup step. Returns `false` for anything non-trivial (e.g.
/// SHA-256 repos, flags, hooks, merges, worktrees) so `git_ok` falls back to the
/// real `git` binary transparently.
pub(in crate::git::write::tests) fn try_git2_setup(dir: &std::path::Path, args: &[&str]) -> bool {
    match args {
        ["init", "-q"] => {
            let mut opts = git2::RepositoryInitOptions::new();
            let _ = opts.initial_head("main");
            git2::Repository::init_opts(dir, &opts).is_ok()
        }
        ["init", "-q", "-b", branch] => {
            let mut opts = git2::RepositoryInitOptions::new();
            let _ = opts.initial_head(branch);
            git2::Repository::init_opts(dir, &opts).is_ok()
        }
        ["config", key, val] if !key.starts_with('-') => {
            let Ok(repo) = git2::Repository::open(dir) else {
                return false;
            };
            let Ok(mut cfg) = repo.config() else {
                return false;
            };
            cfg.set_str(key, val).is_ok()
        }
        ["remote", "add", name, url] if !name.starts_with('-') && !url.starts_with('-') => {
            let Ok(repo) = git2::Repository::open(dir) else {
                return false;
            };
            repo.remote(name, url).is_ok()
        }
        ["branch", name] if !name.starts_with('-') => {
            let Ok(repo) = git2::Repository::open(dir) else {
                return false;
            };
            let Ok(head) = repo.head() else {
                return false;
            };
            let Ok(commit) = head.peel_to_commit() else {
                return false;
            };
            repo.branch(name, &commit, false).is_ok()
        }
        ["branch", "-M", name] if !name.starts_with('-') => {
            let Ok(repo) = git2::Repository::open(dir) else {
                return false;
            };
            let Ok(head) = repo.head() else {
                return false;
            };
            let Ok(commit) = head.peel_to_commit() else {
                return false;
            };
            let target = format!("refs/heads/{name}");
            repo.branch(name, &commit, true).is_ok() && repo.set_head(&target).is_ok()
        }
        ["checkout", "-q", "-b", branch] if !branch.starts_with('-') => {
            git2_checkout_new_branch(dir, branch, None)
        }
        ["checkout", "-q", "-b", branch, start]
            if !branch.starts_with('-') && !start.starts_with('-') =>
        {
            git2_checkout_new_branch(dir, branch, Some(start))
        }
        ["checkout", "-q", branch] if !branch.starts_with('-') => {
            let Ok(repo) = git2::Repository::open(dir) else {
                return false;
            };
            if repo.state() != git2::RepositoryState::Clean {
                return false;
            }
            let refname = format!("refs/heads/{branch}");
            let Ok(obj) = repo.revparse_single(&refname) else {
                return false;
            };
            repo.checkout_tree(&obj, None).is_ok() && repo.set_head(&refname).is_ok()
        }
        ["add", path] if !path.starts_with('-') && *path != "." && !path.contains('*') => {
            let Ok(repo) = git2::Repository::open(dir) else {
                return false;
            };
            let Ok(mut index) = repo.index() else {
                return false;
            };
            index.add_path(std::path::Path::new(path)).is_ok() && index.write().is_ok()
        }
        ["add", "."] => {
            let Ok(repo) = git2::Repository::open(dir) else {
                return false;
            };
            let Ok(mut index) = repo.index() else {
                return false;
            };
            index
                .add_all(["*"], git2::IndexAddOption::DEFAULT, None)
                .is_ok()
                && index.write().is_ok()
        }
        ["commit", "-q", "-m", msg] | ["commit", "-qm", msg] => git2_commit_index(dir, msg, false),
        ["commit", "-q", "-a", "-m", msg]
        | ["commit", "-q", "-am", msg]
        | ["commit", "-qam", msg] => git2_commit_index(dir, msg, true),
        _ => false,
    }
}

fn git2_commit_index(dir: &std::path::Path, msg: &str, update_tracked: bool) -> bool {
    let Ok(repo) = git2::Repository::open(dir) else {
        return false;
    };
    // Keep hooks, merges, rebases, and GPG signing on the real `git` CLI.
    if repo.state() != git2::RepositoryState::Clean {
        return false;
    }
    let Ok(cfg) = repo.config() else {
        return false;
    };
    if cfg.get_bool("commit.gpgsign").unwrap_or(false) {
        return false;
    }
    let Ok(mut index) = repo.index() else {
        return false;
    };
    if update_tracked && index.update_all(["*"], None).is_err() {
        return false;
    }
    let Ok(tree_id) = index.write_tree() else {
        return false;
    };
    if index.write().is_err() {
        return false;
    }
    let Ok(tree) = repo.find_tree(tree_id) else {
        return false;
    };
    let sig = match repo.signature() {
        Ok(s) => s,
        Err(_) => match git2::Signature::now("GitLane Test", "gitlane@example.test") {
            Ok(s) => s,
            Err(_) => return false,
        },
    };
    let parent_commit = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
    let parents: Vec<&git2::Commit<'_>> = parent_commit.iter().collect();
    repo.commit(Some("HEAD"), &sig, &sig, msg, &tree, &parents)
        .is_ok()
}

fn git2_checkout_new_branch(dir: &std::path::Path, branch: &str, start: Option<&str>) -> bool {
    let Ok(repo) = git2::Repository::open(dir) else {
        return false;
    };
    if repo.state() != git2::RepositoryState::Clean {
        return false;
    }
    let commit = match start {
        Some(spec) => {
            let Ok(obj) = repo.revparse_single(spec) else {
                return false;
            };
            let Ok(c) = obj.peel_to_commit() else {
                return false;
            };
            c
        }
        None => {
            let Ok(head) = repo.head() else {
                return false;
            };
            let Ok(c) = head.peel_to_commit() else {
                return false;
            };
            c
        }
    };
    if start.is_some() && repo.checkout_tree(commit.as_object(), None).is_err() {
        return false;
    }
    let refname = format!("refs/heads/{branch}");
    repo.branch(branch, &commit, false).is_ok() && repo.set_head(&refname).is_ok()
}

pub(in crate::git::write::tests) fn git2_init_configured(
    dir: &std::path::Path,
    branch: &str,
    name: &str,
    email: &str,
) -> git2::Repository {
    let mut opts = git2::RepositoryInitOptions::new();
    let _ = opts.initial_head(branch);
    let repo = git2::Repository::init_opts(dir, &opts).expect("init test repository");
    let mut cfg = repo.config().expect("open test repo config");
    cfg.set_str("user.name", name).expect("set user.name");
    cfg.set_str("user.email", email).expect("set user.email");
    cfg.set_bool("commit.gpgsign", false)
        .expect("disable commit.gpgsign");
    repo
}

pub(in crate::git::write::tests) fn git2_commit_files(
    repo: &git2::Repository,
    files: &[(&str, &[u8])],
    msg: &str,
) -> git2::Oid {
    let workdir = repo.workdir().expect("test repo has workdir");
    let mut index = repo.index().expect("open test repo index");
    for (path, bytes) in files {
        let full = workdir.join(path);
        if let Some(parent) = full.parent() {
            std::fs::create_dir_all(parent).expect("create parent dirs");
        }
        std::fs::write(&full, bytes).expect("write fixture file");
        index
            .add_path(std::path::Path::new(path))
            .expect("stage fixture file");
    }
    index.write().expect("write index");
    let tree_id = index.write_tree().expect("write tree");
    let tree = repo.find_tree(tree_id).expect("find tree");
    let sig = repo.signature().expect("read test repo signature");
    let parent = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
    let parents: Vec<&git2::Commit<'_>> = parent.iter().collect();
    repo.commit(Some("HEAD"), &sig, &sig, msg, &tree, &parents)
        .expect("create fixture commit")
}

pub(in crate::git::write::tests) fn rev_parse(repo: &TempRepo, rev: &str) -> String {
    if !rev.starts_with('-')
        && let Ok(r) = git2::Repository::open(&repo.0)
        && let Ok(obj) = r.revparse_single(rev)
    {
        return obj.id().to_string();
    }
    let out = repo.git(&["rev-parse", rev]);
    assert!(out.status.success(), "rev-parse {rev} should resolve");
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

pub(in crate::git::write::tests) fn git_at(
    dir: &std::path::Path,
    args: &[&str],
) -> std::process::Output {
    Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .output()
        .expect("git launches in tests")
}

pub(in crate::git::write::tests) fn git_ok_at(dir: &std::path::Path, args: &[&str]) {
    if try_git2_setup(dir, args) {
        return;
    }
    let out = git_at(dir, args);
    assert!(
        out.status.success(),
        "git {:?} failed\nstderr:\n{}",
        args,
        String::from_utf8_lossy(&out.stderr),
    );
}

/// A repo with one commit on `main` and a configured (but offline) origin.
/// `git config` here keeps commits unsigned so CI without a signing key works.
pub(in crate::git::write::tests) fn repo_with_base_commit(tag: &str) -> (TempRepo, String) {
    let repo = TempRepo::new(tag);
    let r = git2_init_configured(&repo.0, "main", "T", "t@t.t");
    let oid = git2_commit_files(&r, &[("f.txt", b"base\n")], "base");
    r.remote("origin", "https://example.test/r.git")
        .expect("add offline origin");
    (repo, oid.to_string())
}

/// Index entries (`git ls-files`) as owned lines, for asserting what is staged.
pub(in crate::git::write::tests) fn index_entries(repo: &TempRepo) -> Vec<String> {
    if let Ok(r) = git2::Repository::open(&repo.0)
        && let Ok(idx) = r.index()
    {
        return idx
            .iter()
            .map(|entry| String::from_utf8_lossy(&entry.path).into_owned())
            .collect();
    }
    let out = repo.git(&["ls-files"]);
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(str::to_string)
        .collect()
}

/// Path compare that survives macOS `/var` → `/private/var` canonicalization.
pub(in crate::git::write::tests) fn same_path(a: &str, b: &str) -> bool {
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => a.trim_end_matches('/') == b.trim_end_matches('/'),
    }
}

/// A minimal committed repo with one text file, for the file-editor writes.
pub(in crate::git::write::tests) fn repo_with_file(
    tag: &str,
    name: &str,
    contents: &[u8],
) -> TempRepo {
    let repo = TempRepo::new(tag);
    let r = git2_init_configured(&repo.0, "main", "GitLane Test", "gitlane@example.test");
    git2_commit_files(&r, &[(name, contents)], "seed");
    repo
}
