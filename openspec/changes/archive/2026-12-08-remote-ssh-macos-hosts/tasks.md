# Tasks

## 1. Rust remote module (`src-tauri/src/remote/`)

- [x] 1.1 Update `target_for()` in `src-tauri/src/remote/install.rs` to map `Darwin arm64`/`aarch64` → `darwin-arm64` and `Darwin x86_64`/`amd64` → `darwin-x86_64`, and update the `UNSUPPORTED_PLATFORM` message to name Linux and macOS (`x86_64` and `arm64`).
- [x] 1.2 Update `install_script()` in `src-tauri/src/remote/install.rs` to check `/proc/[0-9]*/exe` when `/proc` exists and fall back to `ps -ww -x -u "$(id -u)" -o args= 2>/dev/null | grep -Fqx -- "$old/gitlane-agent"` on hosts without `/proc` (macOS).
- [x] 1.3 Update `terminal_args()` in `src-tauri/src/remote/connect.rs` to fall back from `base64 -d` to `base64 -D` so macOS ≤ 13 BSD `base64` decodes paths cleanly.
- [x] 1.4 Update the doc comment in `src-tauri/src/remote/e2e_tests.rs` so it does not imply Linux-only agent binaries.

## 2. Release workflow (`.github/workflows/release.yml`)

- [x] 2.1 Add `darwin-arm64` (`aarch64-apple-darwin`, `MACOSX_DEPLOYMENT_TARGET=11.0`) and `darwin-x86_64` (`x86_64-apple-darwin`, `MACOSX_DEPLOYMENT_TARGET=10.15`) legs to `release-agent` on `[self-hosted, macOS, ARM64]`.
- [x] 2.2 Replace GNU `sed -i 0,/…/` version stamping in `release-agent` with a 3-line portable `perl -0777 -i -pe` step stamping `src-tauri/Cargo.toml`.
- [x] 2.3 Add macOS toolchain setup (`./.github/actions/setup-rust` with `targets: ${{ matrix.rust_target }}`), per-target persistent `CARGO_TARGET_DIR`, fail-closed `otool -L` system-library check, and `codesign --force -s -` before gzipping and minisign signing.
- [x] 2.4 Update `publish-release` to require and consume `.gz` and `.gz.sig` for all four agent targets (`linux-x86_64`, `linux-arm64`, `darwin-arm64`, `darwin-x86_64`).

## 3. UI copy and docs

- [x] 3.1 Update `dialogs.openRemote.addDescription` and `dialogs.openRemote.pickDescription` in `src/lib/i18n/locales/en/graph.json` and `src/lib/i18n/locales/zh-CN/graph.json` from Linux-only to Linux and macOS.
- [x] 3.2 Update remote SSH platform requirements in `README.md` and `docs-site/src/content/docs/guides/remote-repositories.mdx`.

## 4. Tests & Verification

- [x] 4.1 Update `src-tauri/src/remote/install/tests.rs` to cover `Linux`/`Darwin` × `x86_64`/`amd64`/`arm64`/`aarch64` and unsupported platforms (`FreeBSD amd64`, `Linux armv7l`, `Darwin i386`, empty string).
- [x] 4.2 Run Rust checks: `cargo fmt --all -- --check`, `cargo clippy --all-targets --all-features -- -D warnings`, `cargo clippy --all-targets --no-default-features --features agent -- -D warnings`, `cargo test` (desktop and `--no-default-features --features agent --lib`), and build `gitlane-agent` on macOS (`--profile agent --no-default-features --features agent --bin gitlane-agent`) confirming `otool -L` system-only linkage, `codesign --verify --strict`, and `--version` / stdio `hello`.
- [x] 4.3 Run frontend and repo checks: `bun check`, `bun run lint`, `bun run cycles`, `bun run sizes`, `bun run build`, `bun run test`, and `docs-site` (`bun run typecheck && bun run build && bun run lint:docs`).
- [x] 4.4 Validate `.github/workflows/release.yml` (YAML + `actionlint`) and verify `remote::e2e_tests` against a real macOS SSH host (or move that manual check to `docs/manual-verification-backlog.md` with user agreement).
