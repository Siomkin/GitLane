//! Shared helpers for Rust unit tests.

use std::fs::DirBuilder;
use std::io::ErrorKind;
#[cfg(unix)]
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};

/// A temp path unique to this test process, so suites running side by side on one
/// machine never share a repository. Not created or cleaned up.
pub(crate) fn pid_temp_dir(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("{name}-{}", std::process::id()))
}

/// An atomically created, unique temporary directory (`0700` on Unix) that is
/// removed on drop.
///
/// Using a cryptographic nonce with non-recursive `DirBuilder::create` prevents
/// another local account on a shared temp directory from pre-creating a
/// writable fixture directory before a test writes and executes files inside it.
pub(crate) struct PrivateTempDir(PathBuf);

impl PrivateTempDir {
    pub(crate) fn new(tag: &str) -> Self {
        let root = std::env::temp_dir();
        for _ in 0..8 {
            let mut nonce = [0_u8; 16];
            getrandom::fill(&mut nonce).expect("OS RNG should fill temp-dir nonce");
            let suffix: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
            let path = root.join(format!("gitlane-{tag}-{}-{suffix}", std::process::id()));
            #[cfg_attr(
                not(unix),
                expect(unused_mut, reason = "only Unix sets the directory mode")
            )]
            let mut builder = DirBuilder::new();
            #[cfg(unix)]
            builder.mode(0o700);
            match builder.create(&path) {
                Ok(()) => return Self(path),
                Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
                Err(error) => {
                    panic!(
                        "could not create private temp dir {}: {error}",
                        path.display()
                    );
                }
            }
        }
        panic!("could not allocate a unique private temp dir for {tag}");
    }

    pub(crate) fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for PrivateTempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// An empty git repository in its own [`PrivateTempDir`].
pub(crate) struct TestRepo(PrivateTempDir);

impl TestRepo {
    pub(crate) fn new(tag: &str) -> Self {
        let dir = PrivateTempDir::new(tag);
        git2::Repository::init(dir.path()).expect("test repository should initialize");
        Self(dir)
    }

    /// The worktree root, as commands take it.
    pub(crate) fn path(&self) -> &str {
        self.root().to_str().expect("utf-8 path")
    }

    pub(crate) fn root(&self) -> &Path {
        self.0.path()
    }
}

#[cfg(test)]
mod tests {
    use super::PrivateTempDir;

    #[test]
    fn creates_unique_private_directories() {
        let first = PrivateTempDir::new("unit");
        let second = PrivateTempDir::new("unit");
        assert_ne!(
            first.path(),
            second.path(),
            "consecutive temp dirs must be unique"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(first.path())
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o700, "private temp dir must be mode 0700");
        }
    }
}
