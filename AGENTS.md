# AGENTS.md

Canonical guidance for coding agents working in `GitLane/`. Keep this file lean as a routing map;
put deep subsystem docs in `docs/architecture/` and enforceable checklists in `docs/rules/`.

## What this is

GitLane is a Tauri 2 desktop git client (macOS, Windows, Linux): visual swimlane commit graph,
drag-and-drop branch operations, staging/commit, stash/worktree management, and pull requests
(GitHub, GitLab, Bitbucket, Cursor Origin). Rust core (`src-tauri/`) + React/TypeScript frontend (`src/`).

## Commands

Package manager is **bun** (never npm/yarn). Requires **Git >= 2.36.0** and the Rust toolchain
pinned in `rust-toolchain.toml`.

```bash
bun install
bun run tauri dev             # launch app (first Rust build ~1 min); `bun run dev` has no Rust IPC
bun run build                 # frontend only: bun check + vite build
bun check                     # frontend typecheck (Bun TS 7; primary safety net)
bun run lint                  # oxlint (enforces frontend layer & store import boundaries)
bun run test                  # vitest (node + happy-dom); `test:changed` for fast inner-loop; see src/test/README.md
bun run sizes                 # file-size ceiling ratchet
bun run cycles                # runtime import-cycle ratchet
bun run coverage              # per-file line-coverage ratchet (after `bun run test:coverage`)
(cd src-tauri && cargo check)
(cd src-tauri && cargo fmt --all -- --check)
(cd src-tauri && cargo clippy --all-targets --all-features -- -D warnings)
(cd src-tauri && cargo clippy --all-targets --no-default-features --features agent -- -D warnings)
(cd src-tauri && cargo test)
(cd src-tauri && cargo build)
```

Releases are tag-driven (`vX.Y.Z` stable, `vX.Y.Z-beta.N` beta) — see
[`docs/release-channels.md`](docs/release-channels.md).

## Hard invariants

- **IPC 4-layer lockstep + remote classification:** Every Tauri command lands in one change
  across (1) impl under `src-tauri/src/git/` (or its owning module for non-git domains like
  `terminal`, `updater`, `remote`), (2) `#[tauri::command]` in
  `src-tauri/src/commands/<domain>.rs` + `generate_handler!` in `src-tauri/src/lib.rs`,
  (3) camelCase serde types in `git/types/` (or the non-git domain's module), and (4) typed
  `invoke()` wrapper in `src/lib/api/git/<name>.ts` (flat `src/lib/api/<domain>.ts` for
  non-git domains). Also classify every command as remote-capable (`agent/dispatch.rs`) or
  `LOCAL_ONLY` (`commands/registration_tests/remote_split.rs`). Enforced by
  `src-tauri/src/commands/registration_tests/`.
- **Read/write split:** Reads use `libgit2` (`git2`, `default-features = false` — no network).
  Writes shell out to real `git` via `git/write/<module>` (no re-export facade). Forges go
  through `git/forge/` (`gh` >= 2.95.0, `glab`/REST, Bitbucket REST, `origin` CLI). **Never
  reimplement writes with libgit2.**
- **Async commands:** Every Tauri command is `async fn` wrapping blocking/git2 work in
  `blocking(move || …)` (opening/dropping `git2::Repository` inside the closure). Only
  `SYNC_BY_DESIGN` is exempt.
- **Secrets:** Only `approve_https_credential` (pipes to Git's credential helper),
  `save_provider_token` (writes to the OS keychain), and `answer_ssh_prompt` (hands to the
  asking `ssh` askpass helper) may accept a user-entered secret; never persist one in
  GitLane-managed state or settings, and never log, echo, or return one.
- **Tauri plugins:** Kept intentionally narrow (`dialog`, `opener`, `window-state`, `updater`,
  `process:allow-restart`). Check [`docs/tauri-plugin-decisions.md`](docs/tauri-plugin-decisions.md)
  before adding plugins, capabilities, or CSP entries.
- **Pre-PR verification (avoid duplicate runs):** When touching `src/`, run `bun run build`
  (already runs `bun check && vite build`), `bun run lint`, `bun run sizes`, `bun run cycles`,
  and `bun run test:coverage && bun run coverage` (already runs the full Vitest suite — no need
  to run `bun run test` and `bun run test:coverage` back-to-back; thresholds live in
  `scripts/check-coverage.mjs`, and renamed/moved files must update their baseline key). When
  touching `src-tauri/`, `cargo clippy --all-targets --all-features -- -D warnings` supersedes a
  separate `cargo check`.
- **Compute hygiene for parallel agents & worktrees:** Prefer `sccache`
  (`RUSTC_WRAPPER=sccache`) with per-worktree target directories over sharing one global
  `CARGO_TARGET_DIR` (which serializes parallel builds behind Cargo's build-directory lock).
  Use `cargo test --lib` during iteration, and avoid running the full Vitest suite concurrently
  with heavy Rust builds on core/RAM-constrained laptops.

## Routing map

Before implementing changes in a layer, read the matching rule doc(s) below (do not skip them when applying an OpenSpec change):

| Topic | Source of truth |
| --- | --- |
| Cross-cutting IPC, read/write split, DoD | [`docs/rules/architecture-rules.md`](docs/rules/architecture-rules.md) |
| Rust backend rules & threading | [`docs/rules/architecture-rules-rust.md`](docs/rules/architecture-rules-rust.md) |
| Rust crate layout, feature split, idioms & lints | [`docs/architecture/rust-backend.md`](docs/architecture/rust-backend.md) |
| React frontend rules, SOLID, import direction | [`docs/rules/architecture-rules-react.md`](docs/rules/architecture-rules-react.md) |
| Remote SSH repos & `gitlane-agent` | [`docs/architecture/remote-ssh.md`](docs/architecture/remote-ssh.md) |
| GitHub/multi-account, keychain, OAuth, identities | [`docs/architecture/auth-and-identities.md`](docs/architecture/auth-and-identities.md) |
| Zustand stores, layout, graph canvas, watcher, DnD | [`docs/architecture/frontend.md`](docs/architecture/frontend.md) |
| Design tokens & color roles | [`DESIGN.md`](DESIGN.md) |
| Frontend tests (vitest, happy-dom, IPC mocking) | [`src/test/README.md`](src/test/README.md) |
| Provider OAuth setup | [`docs/provider-oauth-setup.md`](docs/provider-oauth-setup.md) |
| Release channels | [`docs/release-channels.md`](docs/release-channels.md) |

## Planning (OpenSpec)

Spec-driven planning lives in [`openspec/`](openspec/) + [`openspec/config.yaml`](openspec/config.yaml)
(store id `gitlane`; pass `--store gitlane` from `GitLaneProject/`, omit inside `GitLane/`).
Landing is `--store landing` (referenced read-only). Capability IDs are nested (`graph/search`).
Requires `openspec >= 2.1.0`; skills live globally in `~/.agents/skills/openspec-*` (don't select
per-tool adapters in `openspec init`/`update`). Docs-only or pure-refactor changes may `skip_specs`.

## Issues & commits

Tracked in GitHub Issues. End commit messages and PR titles with the issue number when one exists
(`feat(scope): Short summary (#123)`), and put `Closes #123` in the PR description. Omit the
number otherwise.
