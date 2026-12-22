# Fix the gitlane command line launcher

## Why

Four launcher bugs: restarting after an update reopens the original launch path (`gitlane .` becomes `/` on macOS) instead of the last session; a tool that stops its own process group also closes the window it opened; on Linux an `APPIMAGE` variable inherited from another app makes the launcher point at that app; and on Windows the command is missing in Git Bash and breaks when the user name is not ASCII.

## What Changes

- A relaunch after an update carries no launch arguments.
- A release build leaves its caller's process group at startup.
- `APPIMAGE` is used only when the running executable is inside that AppImage.
- Windows also installs an extensionless `gitlane` script for Git Bash, and reaches a non-ASCII `%LOCALAPPDATA%` path through the variable. A launcher written by an earlier version reports `needsUpdate`.

## Capabilities

### Modified Capabilities

- `platform/cli-open`: relaunch and process-group behaviour are added; the installable launcher requirement gains the Linux and Windows cases.

## Impact

- `src-tauri/src/launch_paths.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/cli_launcher/`.
- Existing Windows installs show "Update available" once.
