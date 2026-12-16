use git2::Repository;

pub(in super::super) struct TempRepo(pub(in super::super) std::path::PathBuf);

impl TempRepo {
    pub(in super::super) fn init(tag: &str, remote_url: &str) -> Self {
        use std::sync::atomic::{AtomicU32, Ordering};
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir =
            std::env::temp_dir().join(format!("gitlane-forge-{tag}-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let repo = Repository::init(&dir).unwrap();
        repo.remote("origin", remote_url).unwrap();
        TempRepo(dir)
    }
}

impl Drop for TempRepo {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Add a second remote and record a `gh repo set-default` choice on it.
pub(super) fn set_default_remote(dir: &std::path::Path, name: &str, url: &str, resolved: &str) {
    let repo = Repository::open(dir).unwrap();
    repo.remote(name, url).unwrap();
    repo.config()
        .unwrap()
        .set_str(&format!("remote.{name}.gh-resolved"), resolved)
        .unwrap();
}
