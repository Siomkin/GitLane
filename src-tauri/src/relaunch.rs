//! macOS relaunch after an update.
//!
//! Tauri restarts with `open -n -g` while the old process is still exiting. The
//! Dock then sees a second copy next to the pinned icon's one and adds another
//! icon, and the new window opens behind other apps. Here a small helper waits
//! for this process to exit, then opens the bundle the ordinary way.

use std::io;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Manager, RunEvent};

/// Whether the exit in progress is a restart; `RunEvent::Exit` does not say.
static RESTARTING: AtomicBool = AtomicBool::new(false);

/// `$1` pid to wait for, `$2` opener, `$3` bundle. The wait gives up after 10s,
/// because a parent that never reaps the old process keeps its pid alive. The
/// opener is retried: LaunchServices can still list the old copy for a moment.
const HELPER: &str = r#"
i=0
while kill -0 "$1" 2>/dev/null && [ $i -lt 100 ]; do sleep 0.1; i=$((i+1)); done
for _ in 1 2 3 4 5 6 7 8 9 10; do "$2" "$3" && exit 0; sleep 0.3; done
exit 1
"#;

/// Take over a requested restart on `RunEvent::Exit`: the plugins have saved their
/// state by then, and Tauri has not started its own restart yet.
pub(crate) fn on_run_event(app: &AppHandle, event: &RunEvent) {
    match event {
        RunEvent::ExitRequested { code, .. } => {
            RESTARTING.store(*code == Some(tauri::RESTART_EXIT_CODE), Ordering::Relaxed);
        }
        RunEvent::Exit if RESTARTING.load(Ordering::Relaxed) => exit_and_reopen(app),
        _ => {}
    }
}

/// Returns only when it could not take over (not running from a bundle, or no
/// helper), leaving the restart to Tauri.
fn exit_and_reopen(app: &AppHandle) {
    let Some(bundle) = tauri::process::current_binary(&app.env())
        .ok()
        .and_then(|binary| bundle_root(&binary))
    else {
        return;
    };
    if spawn_helper(std::process::id(), Path::new("/usr/bin/open"), &bundle).is_ok() {
        app.cleanup_before_exit();
        std::process::exit(0);
    }
}

/// `X.app` for a binary at `X.app/Contents/MacOS/<name>`.
fn bundle_root(binary: &Path) -> Option<PathBuf> {
    let macos = binary.parent()?;
    let root = macos.parent()?.parent()?;
    (macos.ends_with("Contents/MacOS") && root.extension()? == "app").then(|| root.to_path_buf())
}

/// Its own process group and no inherited stdio, so it outlives this process.
fn spawn_helper(pid: u32, opener: &Path, bundle: &Path) -> io::Result<Child> {
    Command::new("/bin/sh")
        .args(["-c", HELPER, "gitlane-relaunch"])
        .arg(pid.to_string())
        .arg(opener)
        .arg(bundle)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::time::Duration;

    use super::{bundle_root, spawn_helper};
    use crate::test_support::PrivateTempDir;

    #[test]
    fn finds_the_bundle_only_for_a_bundled_binary() {
        assert_eq!(
            bundle_root(Path::new("/Applications/My App.app/Contents/MacOS/app")),
            Some(PathBuf::from("/Applications/My App.app"))
        );
        assert_eq!(bundle_root(Path::new("/src/target/debug/app")), None);
    }

    #[test]
    fn opens_the_bundle_only_after_the_old_process_exits() {
        let tmp = PrivateTempDir::new("relaunch");
        let opened = tmp.path().join("My App.app");
        let mut old = Command::new("/bin/sleep").arg("60").spawn().expect("old");

        let mut helper =
            spawn_helper(old.id(), Path::new("/usr/bin/touch"), &opened).expect("helper");
        std::thread::sleep(Duration::from_millis(500));
        assert!(!opened.exists(), "opened while the old process was running");

        old.kill().expect("stop old");
        old.wait().expect("reap old");
        assert!(helper.wait().expect("helper exit").success());
        assert!(opened.exists());
    }
}
