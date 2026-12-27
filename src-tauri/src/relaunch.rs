//! macOS relaunch after an update.
//!
//! Tauri restarts with `open -n -g` while the old process is still exiting. The
//! Dock then sees a second copy next to the pinned icon's one and adds another
//! icon, and the new window opens behind other apps. Here a small helper waits
//! for this process to exit, then opens the bundle in front.

use std::io;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Manager, RunEvent};

/// Whether the exit in progress is a restart; `RunEvent::Exit` does not say.
static RESTARTING: AtomicBool = AtomicBool::new(false);

/// `$1` pid to wait for, `$2` opener, `$3` bundle, `$4` executable. The wait gives
/// up after 10s, because a parent that never reaps the old process keeps its pid
/// alive. `-n` always starts a new copy; a plain `open` could focus one that hangs
/// on exit. This process is gone by then, so a failed `open` runs the executable.
const HELPER: &str = r#"
i=0
while kill -0 "$1" 2>/dev/null && [ $i -lt 100 ]; do sleep 0.1; i=$((i+1)); done
"$2" -n "$3" || exec "$4"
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
    let Ok(binary) = tauri::process::current_binary(&app.env()) else {
        return;
    };
    let Some(bundle) = bundle_root(&binary) else {
        return;
    };
    let open = Path::new("/usr/bin/open");
    if spawn_helper(std::process::id(), open, &bundle, &binary).is_ok() {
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
fn spawn_helper(pid: u32, opener: &Path, bundle: &Path, binary: &Path) -> io::Result<Child> {
    Command::new("/bin/sh")
        .args(["-c", HELPER, "gitlane-relaunch"])
        .arg(pid.to_string())
        .arg(opener)
        .arg(bundle)
        .arg(binary)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::time::Duration;

    use super::{bundle_root, spawn_helper};
    use crate::test_support::PrivateTempDir;

    fn script(path: &Path, body: &str) {
        fs::write(path, format!("#!/bin/sh\n{body}\n")).expect("write script");
        fs::set_permissions(path, fs::Permissions::from_mode(0o700)).expect("make executable");
    }

    #[test]
    fn finds_the_bundle_only_for_a_bundled_binary() {
        assert_eq!(
            bundle_root(Path::new("/Applications/My App.app/Contents/MacOS/app")),
            Some(PathBuf::from("/Applications/My App.app"))
        );
        assert_eq!(bundle_root(Path::new("/src/target/debug/app")), None);
    }

    #[test]
    fn opens_a_new_copy_only_after_the_old_process_exits() {
        let tmp = PrivateTempDir::new("relaunch");
        let opener = tmp.path().join("open");
        script(&opener, r#"[ "$1" = -n ] && /usr/bin/touch "$2""#);
        let opened = tmp.path().join("My App.app");
        let mut old = Command::new("/bin/sleep").arg("60").spawn().expect("old");

        let mut helper =
            spawn_helper(old.id(), &opener, &opened, Path::new("/usr/bin/false")).expect("helper");
        std::thread::sleep(Duration::from_millis(500));
        assert!(!opened.exists(), "opened while the old process was running");

        old.kill().expect("stop old");
        old.wait().expect("reap old");
        assert!(helper.wait().expect("helper exit").success());
        assert!(opened.exists());
    }

    #[test]
    fn runs_the_executable_when_open_fails() {
        let tmp = PrivateTempDir::new("relaunch-fallback");
        let binary = tmp.path().join("my app");
        script(&binary, r#"/usr/bin/touch "$0.started""#);
        let mut old = Command::new("/usr/bin/true").spawn().expect("old");
        old.wait().expect("reap old");

        let failing_open = Path::new("/usr/bin/false");
        let mut helper = spawn_helper(old.id(), failing_open, Path::new("/My App.app"), &binary)
            .expect("helper");
        assert!(helper.wait().expect("helper exit").success());
        assert!(tmp.path().join("my app.started").exists());
    }
}
