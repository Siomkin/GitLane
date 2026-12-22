//! End-to-end `config_env` scenarios. The config-location variables are
//! process-global, so each scenario runs [`open_env_child`] in a child test
//! process with its own environment and reads back what that child saw. Unix
//! only: libgit2 finds `HOME` and XDG config differently on Windows.

use std::path::{Path, PathBuf};
use std::process::Command;

use super::super::{ACROSS_FS_VAR, CONFIG_LOCATION_VARS, REDIRECT_VARS};

const CHILD_MARKER: &str = "GITLANE_CONFIG_ENV_CHILD_REPO";
const CHILD_TEST: &str = "git::read::config_env::tests::scenarios::open_env_child";
const UNTRACKED: &str = "build-output.log";

/// Runs only inside the child [`child_view`] starts: reports the unstaged
/// paths and the branch the real open and status code see for the repository.
#[test]
fn open_env_child() {
    let Some(repo) = std::env::var_os(CHILD_MARKER) else {
        return;
    };
    let path = repo.to_str().expect("utf-8 fixture path");
    let changes = crate::git::status::working_changes(path).expect("working changes");
    let unstaged: Vec<_> = changes.unstaged.iter().map(|c| c.path.as_str()).collect();
    println!("CHILD-UNSTAGED={}", unstaged.join(","));
    let opened = crate::git::read::open(path).expect("open");
    let head = opened.head().expect("head");
    println!("CHILD-HEAD={}", head.shorthand().unwrap_or_default());
}

struct ChildView {
    unstaged: Vec<String>,
    head: String,
}

impl ChildView {
    fn hides_untracked(&self) -> bool {
        !self.unstaged.iter().any(|p| p == UNTRACKED)
    }
}

fn child_view(repo: &Path, home: &Path, envs: &[(&str, &Path)]) -> ChildView {
    let mut cmd = Command::new(std::env::current_exe().expect("current test executable"));
    cmd.args(["--exact", CHILD_TEST, "--nocapture", "--test-threads=1"]);
    for key in CONFIG_LOCATION_VARS
        .iter()
        .chain(REDIRECT_VARS)
        .chain(crate::git::REPOSITORY_LOCAL_ENV_VARS)
        .chain(&["GIT_CEILING_DIRECTORIES", ACROSS_FS_VAR])
    {
        cmd.env_remove(key);
    }
    cmd.env_remove("XDG_CONFIG_HOME")
        .env("HOME", home)
        .env(CHILD_MARKER, repo);
    for (key, value) in envs {
        cmd.env(key, value);
    }
    let out = cmd.output().expect("launch config-env child");
    let stdout = String::from_utf8_lossy(&out.stdout);
    assert!(
        out.status.success(),
        "child failed:\nstdout:\n{stdout}\nstderr:\n{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let field = |name: &str| {
        stdout
            .lines()
            .find_map(|l| l.split_once(name).map(|(_, value)| value))
            .unwrap_or_else(|| panic!("child printed no {name}:\n{stdout}"))
            .to_string()
    };
    let unstaged = field("CHILD-UNSTAGED=");
    ChildView {
        unstaged: unstaged
            .split(',')
            .filter(|p| !p.is_empty())
            .map(str::to_string)
            .collect(),
        head: field("CHILD-HEAD="),
    }
}

struct Fixture(PathBuf);

impl Fixture {
    fn new(tag: &str) -> Self {
        use std::sync::atomic::{AtomicU32, Ordering};
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "gitlane-config-env-{tag}-{}-{n}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("home")).unwrap();
        // Canonical, so `includeIf "gitdir:…"` matches through /var → /private/var.
        Self(dir.canonicalize().unwrap())
    }

    fn home(&self) -> PathBuf {
        self.0.join("home")
    }

    fn write(&self, rel: &str, contents: &str) -> PathBuf {
        let path = self.0.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, contents).unwrap();
        path
    }

    /// A repository on `branch` with one commit and an untracked [`UNTRACKED`].
    fn repo(&self, name: &str, branch: &str) -> PathBuf {
        let dir = self.0.join(name);
        let mut opts = git2::RepositoryInitOptions::new();
        opts.initial_head(branch).unwrap();
        let repo = git2::Repository::init_opts(&dir, &opts).unwrap();
        std::fs::write(dir.join("tracked.txt"), "seed\n").unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("tracked.txt")).unwrap();
        index.write().unwrap();
        let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
        let sig = git2::Signature::now("GitLane", "gitlane@example.test").unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .unwrap();
        std::fs::write(dir.join(UNTRACKED), "log\n").unwrap();
        dir
    }

    fn excludes_config(&self, rel: &str) -> PathBuf {
        let ignore = self.write(&format!("{rel}.ignore"), &format!("{UNTRACKED}\n"));
        self.write(
            rel,
            &format!("[core]\n\texcludesFile = {}\n", ignore.display()),
        )
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// The issue: `core.excludesFile` lives in the file `GIT_CONFIG_GLOBAL` names.
#[test]
fn git_config_global_excludes_file_hides_untracked() {
    let fx = Fixture::new("global");
    let repo = fx.repo("repo", "main");
    let global = fx.excludes_config("global.gitconfig");

    let plain = child_view(&repo, &fx.home(), &[]);
    assert_eq!(
        plain.unstaged,
        vec![UNTRACKED],
        "no rule without the override"
    );
    let overridden = child_view(&repo, &fx.home(), &[("GIT_CONFIG_GLOBAL", &global)]);
    assert!(
        overridden.hides_untracked(),
        "GIT_CONFIG_GLOBAL's excludesFile must apply: {:?}",
        overridden.unstaged
    );
}

/// The issue's literal steps (`~/.gitconfig`, no override) must keep working.
#[test]
fn home_gitconfig_excludes_file_still_hides_untracked() {
    let fx = Fixture::new("home");
    let repo = fx.repo("repo", "main");
    fx.excludes_config("home/.gitconfig");
    assert!(child_view(&repo, &fx.home(), &[]).hides_untracked());
}

/// `includeIf "gitdir:"` needs the repository while the override is parsed.
#[test]
fn git_config_global_include_if_gitdir_is_scoped_to_its_repository() {
    let fx = Fixture::new("includeif");
    let repo_a = fx.repo("repo-a", "main");
    let repo_b = fx.repo("repo-b", "main");
    let scoped = fx.excludes_config("scoped.gitconfig");
    let global = fx.write(
        "global.gitconfig",
        &format!(
            "[includeIf \"gitdir:{}/\"]\n\tpath = {}\n",
            repo_a.display(),
            scoped.display()
        ),
    );
    let envs = [("GIT_CONFIG_GLOBAL", global.as_path())];
    assert!(child_view(&repo_a, &fx.home(), &envs).hides_untracked());
    assert!(!child_view(&repo_b, &fx.home(), &envs).hides_untracked());
}

/// With no `core.excludesFile` anywhere, Git falls back to the XDG `git/ignore`.
#[test]
fn default_xdg_ignore_applies_beside_git_config_global() {
    let fx = Fixture::new("xdg");
    let repo = fx.repo("repo", "main");
    fx.write("home/.config/git/ignore", &format!("{UNTRACKED}\n"));
    let global = fx.write("global.gitconfig", "[user]\n\tname = Test\n");
    let envs = [("GIT_CONFIG_GLOBAL", global.as_path())];
    assert!(child_view(&repo, &fx.home(), &envs).hides_untracked());
}

/// An inherited redirect must not point the open at another repository.
#[test]
fn inherited_git_common_dir_never_redirects_the_open() {
    let fx = Fixture::new("commondir");
    let repo = fx.repo("repo", "repo-branch");
    let other = fx.repo("other", "other-branch");
    let global = fx.excludes_config("global.gitconfig");
    let other_git = other.join(".git");
    let envs = [
        ("GIT_CONFIG_GLOBAL", global.as_path()),
        ("GIT_COMMON_DIR", other_git.as_path()),
    ];
    assert_eq!(child_view(&repo, &fx.home(), &envs).head, "repo-branch");
}

/// Exported `GIT_CEILING_DIRECTORIES` / `GIT_DIR` cannot redirect an open of a
/// named path, so the override still applies and the right repository opens.
#[test]
fn exported_ceiling_and_git_dir_keep_the_override() {
    let fx = Fixture::new("ceiling");
    let repo = fx.repo("repo", "repo-branch");
    let other = fx.repo("other", "other-branch");
    let global = fx.excludes_config("global.gitconfig");
    let other_git = other.join(".git");
    let envs = [
        ("GIT_CONFIG_GLOBAL", global.as_path()),
        ("GIT_CEILING_DIRECTORIES", repo.as_path()),
        ("GIT_DIR", other_git.as_path()),
    ];
    let view = child_view(&repo, &fx.home(), &envs);
    assert!(
        view.hides_untracked(),
        "override must apply: {:?}",
        view.unstaged
    );
    assert_eq!(view.head, "repo-branch");
}
