# Proposal

**Jira:** None (GitHub issue [#685](https://github.com/Siomkin/GitLane/issues/685)).
**Processes touched:** Rust (`src-tauri/src/remote/`), frontend copy (`src/lib/i18n/locales/`), CI/release workflow (`.github/workflows/release.yml`), docs (`README.md`, `docs-site/`). No IPC command signatures or wire types change.

## Why

GitLane's remote SSH repository support currently allows only Linux (`x86_64` and `aarch64`) hosts; opening a repository on a macOS host fails immediately with `UNSUPPORTED_PLATFORM` (`Darwin arm64` / `Darwin x86_64`). Many users run Mac mini, Mac Studio, or older Intel Macs as home servers or dedicated build boxes, and the headless `gitlane-agent` already compiles and runs natively on macOS.

## What Changes

- Accept `Darwin arm64` / `aarch64` (`darwin-arm64`) and `Darwin x86_64` / `amd64` (`darwin-x86_64`) in remote host platform detection (`src-tauri/src/remote/install.rs`) and update the unsupported-platform error copy.
- Make agent version pruning in `install_script()` work on macOS where `/proc` does not exist by falling back to `ps` so a running older agent is not removed.
- Make the remote terminal's `base64` path decode in `terminal_args()` (`src-tauri/src/remote/connect.rs`) fall back from `-d` to `-D` so macOS 13 and older Intel Macs decode paths cleanly.
- Extend the `release-agent` job in `.github/workflows/release.yml` to build, verify system-only dynamic linkage (`otool -L`), ad-hoc sign (`codesign`), gzip, minisign-sign, and attach `gitlane-agent-darwin-arm64.gz` and `gitlane-agent-darwin-x86_64.gz` (plus `.sig`), and update `publish-release` to require all four agent targets.
- Update remote-SSH copy in `src/lib/i18n/locales/{en,zh-CN}/graph.json`, `README.md`, and `docs-site/src/content/docs/guides/remote-repositories.mdx` (with matching marketing copy in the sibling `landing` repo).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `remote/ssh-repos`: Expand the `Supported server platforms` requirement from Linux (`x86_64`, `aarch64`) only to Linux and macOS (`x86_64`, `arm64`/`aarch64`).

## Non-goals

- Windows or BSD (`FreeBSD`, `OpenBSD`, etc.) remote SSH server support.
- Apple Developer ID notarization of `gitlane-agent` (binaries are uploaded over SSH without `com.apple.quarantine`, verified by GitLane via the Tauri minisign key, and only require a valid ad-hoc signature on Apple Silicon).
- Adding macOS runners to PR CI (`ci.yml` stays Linux-gated per `docs/rules/architecture-rules.md`).
- New IPC commands, new Tauri plugins, or changes to SSH authentication / askpass / forge auth behavior.

## Impact

- **Reference patterns to follow:** Follow the existing Linux entries in `src-tauri/src/remote/install.rs` (`target_for`, `install_script`), `src-tauri/src/remote/connect.rs` (`terminal_args`), and the existing `[self-hosted, macOS, ARM64]` + `install-locked.sh` legs in `.github/workflows/release.yml` (`release-app`).
- **Secrets, auth, and IPC risk:** None added. No IPC commands or secret-handling paths change; `gitlane-agent` continues to be verified against the updater minisign public key before upload, no provider tokens or secrets touch JS/Zustand or reach the server, and only `approve_https_credential`, `save_provider_token`, and `answer_ssh_prompt` accept transient user-entered secrets.
- **Cross-product note:** User-facing copy on `gitlane.space` (`Landing/`) mentions Linux-only SSH servers and should stay aligned with this change (tracked separately in `Landing/`).
