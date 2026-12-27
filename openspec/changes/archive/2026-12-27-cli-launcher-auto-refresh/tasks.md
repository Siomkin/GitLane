# Tasks

- [x] 1.1 Add `refresh_outdated` to `cli_launcher/mod.rs`, reusing the status and install code; verify in `unix/tests/launch.rs` that an outdated launcher qualifies and one for another copy of GitLane does not
- [x] 1.2 Call it from the startup worker in `lib.rs`, logging a failure
- [x] 1.3 Run `cargo fmt`, both clippy configurations and `cargo test`; verify all pass
- [x] 1.4 Start a debug build with `GITLANE_CLI_LAUNCHER_DIR` set to a scratch folder; verify an outdated launcher is rewritten, and one for another copy of GitLane and a missing one are left alone
