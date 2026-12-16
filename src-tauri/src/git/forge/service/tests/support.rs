use super::super::*;
use crate::git::forge::{ForgeKind, RemoteForge};

pub(super) fn remote(kind: ForgeKind, host: &str) -> RemoteForge {
    RemoteForge {
        kind,
        host: host.to_string(),
    }
}

pub(super) fn account(host: &str) -> GithubAccountRef {
    GithubAccountRef {
        provider: "gh".into(),
        host: host.into(),
        account_id: "account-that-does-not-exist".into(),
        login: "account-that-does-not-exist".into(),
    }
}

/// A throwaway git repo with a single `origin` remote, so a service call runs
/// the real forge-detection + dispatch path against a concrete workdir.
pub(super) struct TempRepo(pub(super) std::path::PathBuf);

impl TempRepo {
    pub(super) fn init(tag: &str, remote_url: &str) -> Self {
        use std::sync::atomic::{AtomicU32, Ordering};
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir =
            std::env::temp_dir().join(format!("gitlane-svc-{tag}-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let repo = git2::Repository::init(&dir).unwrap();
        repo.remote("origin", remote_url).unwrap();
        TempRepo(dir)
    }

    pub(super) fn path(&self) -> &str {
        self.0.to_str().unwrap()
    }
}

impl Drop for TempRepo {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
