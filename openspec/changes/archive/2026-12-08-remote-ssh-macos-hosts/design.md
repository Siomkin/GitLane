# Design

## Context

See `proposal.md` for motivation and scope. On the desktop side, `src-tauri/src/remote/install.rs` probes a remote host with `uname -sm`, maps that output to a release asset name via `target_for()`, downloads and minisign-verifies `gitlane-agent-<target>.gz`, and uploads it over `ssh` via `install_script()`. The headless `gitlane-agent` (`--no-default-features --features agent`) already builds cleanly on macOS with `git2` (vendored libgit2), `notify` (FSEvents), and `shell::path()` (login-shell PATH + `/opt/homebrew/bin` and `/usr/local/bin` fallback), linking only stock macOS frameworks and `/usr/lib/` libraries.

**Architecture constraints check:**
- **Engine:** No new git reads, writes, or forge commands — reuses the existing headless `gitlane-agent` engine and desktop SSH transport.
- **IPC layers:** None changed; no new or modified Tauri commands or wire types.
- **Frontend stores & layout:** No Zustand store or folder-module changes (locale copy updates only in `src/lib/i18n/locales/{en,zh-CN}/graph.json`); graph layout remains in Rust.
- **Dependencies (`docs/tauri-plugin-decisions.md`):** No new crates, Tauri plugins, JS packages, capabilities, or CSP entries.
- **Size-ceiling plan:** `src-tauri/src/remote/install.rs` (~334 → ~340 lines) and `src-tauri/src/remote/connect.rs` (~345 → ~346 lines) sit in the Rust look band (251–400) and remain well below the 400-line ceiling; no split is needed for this small delta.

## Goals / Non-Goals

**Goals:**
- Support `Darwin arm64` and `Darwin x86_64` SSH hosts end-to-end with the same install, signature-verification, pruning, watch, and remote-terminal behavior as Linux hosts.
- Produce self-contained macOS agent release assets (`gitlane-agent-darwin-arm64.gz` and `gitlane-agent-darwin-x86_64.gz`, plus `.sig`) that run on both modern Apple Silicon Macs and older Intel Macs without requiring Homebrew or Xcode on the target host.

**Non-Goals:**
- Cross-compiling macOS binaries from Linux (osxcross).
- Apple Developer ID signing or notarization of `gitlane-agent`.
- Changing PR CI (`ci.yml`) to add macOS runners.

## Decisions

### D1: Target naming and `uname -sm` mapping
Map `(Darwin, x86_64 | amd64)` → `darwin-x86_64` and `(Darwin, aarch64 | arm64)` → `darwin-arm64` in `target_for()`, matching the existing `linux-x86_64` / `linux-arm64` asset naming convention and GitHub issue #685.

*Alternative considered:* Naming assets `macos-arm64` / `macos-x86_64` like the desktop DMGs. Rejected because `release-agent` assets follow `<uname -s lowercase>-<arch>` (`linux-*` / `darwin-*`), matching `target_for()` and avoiding drift from #685.

### D2: Build macOS agents on `[self-hosted, macOS, ARM64]` with linkage and signature guards
Extend `release-agent` in `.github/workflows/release.yml` with `darwin-arm64` (`aarch64-apple-darwin`, `MACOSX_DEPLOYMENT_TARGET=11.0`) and `darwin-x86_64` (`x86_64-apple-darwin`, `MACOSX_DEPLOYMENT_TARGET=10.15`) on `[self-hosted, macOS, ARM64]` — the same runner already required by `runner-check`, `preflight`, and `release-app`.
- Use the repo's composite action `./.github/actions/setup-rust` (which reads `rust-toolchain.toml`, runs `install-locked.sh` on self-hosted runners, and invokes `dtolnay/rust-toolchain`) with `targets: ${{ matrix.rust_target }}` because `release-agent` runs concurrently with `release-app` on the same Mac runner.
- Give each macOS agent leg its own persistent `CARGO_TARGET_DIR` (`$HOME/.cache/gitlane-release/target-agent-<target>`) so parallel legs never contend on a Cargo directory lock.
- Fail closed if `otool -L` reports any dynamic library outside `/System/Library/` or `/usr/lib/` so Homebrew dylibs can never leak into a release agent.
- Run `codesign --force -s -` on both macOS targets. Apple Silicon refuses unsigned Mach-O binaries; binaries uploaded over SSH carry no `com.apple.quarantine` attribute, so ad-hoc signing + minisign verification before upload is sufficient without Apple notarization.

*Alternative considered:* GitHub-hosted `macos-15` runners. Rejected to match `release-app`'s runner policy (saving 10×-billed macOS minutes and reusing the already-online self-hosted runner).

### D3: Portable version stamping and fail-closed release asset verification
Replace GNU `sed -i -E "0,/…/"` in `release-agent` (which fails on macOS BSD `sed`) with a 3-line portable `perl -0777 -i -pe` step stamping `src-tauri/Cargo.toml` (matching `perl` already used by `install-locked.sh` on both Ubuntu and macOS). In `publish-release`, require and consume `.gz` and `.gz.sig` for all four agent targets (`linux-x86_64`, `linux-arm64`, `darwin-arm64`, `darwin-x86_64`) instead of silently allowing missing agent assets.

### D4: macOS shell portability in `install_script()` and `terminal_args()`
- **Running-agent pruning check (`install.rs`):** Keep `/proc/[0-9]*/exe` when `[ -d /proc ]` (Linux); otherwise fall back to `ps -ww -x -u "$(id -u)" -o args= 2>/dev/null | grep -Fqx -- "$old/gitlane-agent"` so a running older agent is not pruned on macOS. Exact full-line match (`-Fqx`) prevents the install shell's own command line from matching, and because `connect.rs` invokes `~/<agent_path>` with no arguments, `args=` matches `"$old/gitlane-agent"` even when `$HOME` traverses a symlink.
- **Remote terminal path decode (`connect.rs`):** Change `base64 -d` to `base64 -d 2>/dev/null || printf %s {path} | base64 -D` because macOS ≤ 13 BSD `base64` only accepts `-D` / `--decode` while Linux/BusyBox and macOS 14+ accept `-d`.

## Risks / Trade-offs

- **Self-hosted Mac runner Homebrew pollution** → Mitigated by the fail-closed `otool -L` check in `release-agent` that aborts the release if any non-system dylib is linked.
- **`x86_64-apple-darwin` cross-compiled on ARM64 runner** → Already proven in `release-app` on the same runner; `MACOSX_DEPLOYMENT_TARGET=10.15` keeps compatibility with older Intel Macs (Catalina and newer).
- **Rosetta-translated SSH shell on Apple Silicon** → If a user deliberately configures `sshd`/shell under Rosetta, `uname -sm` reports `Darwin x86_64` and `darwin-x86_64` is installed; `/usr/bin/git` then hits GitLane's existing `ROSETTA_GIT_UNAVAILABLE` guidance (`git/write/cli/version.rs`). Standard macOS `sshd` is native arm64e.
- **Stale `git` on older macOS hosts** → Older Intel Macs may have an outdated Apple `/usr/bin/git`; `shell::path()` already resolves the user's login shell PATH and falls back to `/opt/homebrew/bin` and `/usr/local/bin`, and the agent hello check enforces Git ≥ 2.36.0 with the standard error.
