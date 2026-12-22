# Tasks

## 1. Implementation

- [x] 1.1 Manage a relaunch environment without launch arguments and leave the caller's process group in release builds (`launch_paths.rs`).
- [x] 1.2 Accept `APPIMAGE` only for an executable inside `APPDIR` (`cli_launcher/unix.rs`).
- [x] 1.3 Install, update and remove the Git Bash script, and keep non-ASCII paths out of the batch commands (`cli_launcher/windows/`, `cli_launcher/shim.rs`).
- [x] 1.4 Detach in the launcher script, and report `usable` so Settings keeps the `gitlane` command during an update.

## 2. Verification

- [x] 2.1 Cover each fix with a Rust unit test, and run the Rust and frontend gates.
