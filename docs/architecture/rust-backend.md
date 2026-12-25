# Rust Backend Architecture (`src-tauri/`)

Enforceable backend rules (subprocess wrappers, response bounds, `SYNC_BY_DESIGN`, error
redaction, 400-line file ceiling) live in
[architecture-rules-rust.md](../rules/architecture-rules-rust.md). This document is the
structural and idiomatic map for `src-tauri/`.

## Crate targets & feature split

`src-tauri` is one Rust 2024 crate (`rust-version = "1.100"`, pinned in `rust-toolchain.toml`)
with two binaries gated by additive features:

- **`desktop` (default)** → `src/main.rs` (`GitLane`): Tauri 2 runtime, plugins (`dialog`,
  `opener`, `window-state`, `updater`, `process`), OS keychain (`keyring`), PTY
  (`portable-pty`), SSH config (`ssh2-config`), and `minisign-verify`.
- **`agent`** → `src/bin/gitlane-agent.rs` (`gitlane-agent`): headless git core uploaded to
  remote SSH hosts (`--no-default-features --features agent`, `profile.agent` with `opt-level = "z"`
  and `lto = true`). No Tauri, no keychain, no PTY.

Both feature sets must stay clippy-clean (`-D warnings`). Never let `desktop`-only crates leak
into `git/` or agent-shared modules.

## Module map & layering

Dependency direction flows strictly downward:

```
commands/ (Tauri IPC + desktop adapters)  ──┐
agent/    (SSH JSON-lines dispatch)       ──┼──► git/ (Tauri-free core)
remote/   (desktop SSH client & askpass)  ──┘         ├── read, status, graph, conflicts, worktree_fs (libgit2 / cap-std)
                                                      ├── write/ (real `git` CLI; no re-export facade)
                                                      ├── forge/ (gh, glab, Bitbucket REST, origin)
                                                      ├── oauth/ (ureq + rustls behind HttpTransport)
                                                      ├── transport_auth, credentials, credential_bridge
                                                      └── types/ (camelCase wire DTOs + CommandError)
```

Supporting top-level modules:
- `watcher/` — `notify`-based worktree + `.git` watcher (desktop emits Tauri events; agent uses an `OnChange` callback).
- `shell/` — augmented `PATH` for macOS GUI launches + `timed.rs` process-group watchdog (`killpg`).
- `redact/` — secret redaction applied once at the command boundary.
- `app_data.rs` — app-data directory plus strict JSON reads and atomic, owner-only writes for the
  settings files kept there. A store that edits its file reads it with `read_json(..)?`, so a
  damaged file is never saved over.
- `secrets.rs` — OS keychain wrapper (`keyring` + attribute-only macOS existence check via `keyring-core`) and `MemoryStore` for tests.
- `auth_providers/`, `signing_keys.rs`, `terminal.rs`, `terminal_agents/`, `acp/`, `updater/`, `diagnostics.rs`.

### Tauri-free core (`git/`)

Nothing under `src-tauri/src/git/` may reference `tauri::` or `AppHandle` (enforced by
`commands/registration_tests/tauri_free_core.rs`). Pass `&Path` for app-data directories and
`&dyn Fn(&Payload)` (or `Arc<dyn Fn + Send + Sync>`) for progress callbacks; `commands/`
adapts those to `AppHandle` and `events::emit`. The same test rejects references from `git/`
up to the modules built on it (`commands`, `events`, `external_editors`, `remote`, `agent`, …).

## Key architectural patterns

- **Facade + focused submodules:** Read domains (`read`, `status`, `graph`, `conflicts`,
  `worktree_fs`, `types`) and `forge.rs` (whose parsing helpers also classify Azure DevOps,
  Gitea, and Forgejo/Codeberg) expose a stable `foo.rs` facade over `foo/` submodules, keeping
  shared data types in the parent so children see them without widening visibility. `write.rs`
  is module declarations only — callers name the owning module (e.g. `git::write::branches::*`).
  Stash work lives under `write/stashes/`; the Worktree Removal Lease under `write/worktrees/`.
- **Capability-scoped worktree I/O:** File viewer/editor paths go through `git/worktree_fs/`
  backed by `cap-std` / `cap-fs-ext`, refusing symlinks on every component so a repo cannot
  escape its root.
- **Explicit subject preconditions on writes:** History-changing writes carry the branch/oid
  acted on and validate against live git state (`write/head.rs`, `state_lease.rs`, or
  `update-ref <ref> <new> <old>`) before mutating.
- **Typed errors → one boundary type:** Internal error enums (`WriteError`, `HttpError`,
  `SecretError`, `CaptureError` via `thiserror`, plus manual `GithubError`/`RepoOpenError`
  and external `git2::Error`) convert via `From` into `CommandError` (`git/types/error.rs`;
  `WriteError` and `CaptureError` implement `From` in their own modules) inside
  `commands::blocking` / `commands::sync`, which redacts once. Never expose `Result<_, String>`
  on a `#[tauri::command]`.
- **Fresh `git2::Repository` per call:** Never cache or share a `git2::Repository` handle
  across calls (`Repository` is `!Sync` and repo state changes externally); every read opens
  via `Repository::discover`, reads, and drops inside `commands::blocking(move || …)`.

## Idiomatic Rust conventions (enforced by `Cargo.toml` lints)

`src-tauri/Cargo.toml` enables a strict `[lints.clippy]` and `[lints.rust]` set (adopted from
`rust-best-practices` / BeautifulRust). Follow these when writing or refactoring Rust here:

- **Ownership & borrowing:** Take `&str`, `&[T]`, `&Path`, or `Option<&T>` instead of `&String`,
  `&Vec<T>`, or `&Option<T>`. Do not `.clone()` just to appease the borrow checker
  (`redundant_clone`, `needless_pass_by_value`, `clone_on_ref_ptr`). Use `Arc::clone(&x)`
  explicitly when cloning ref-counted pointers.
- **Types over primitives:** Use enums instead of `bool` parameters (`fn_params_excessive_bools`),
  `Option` instead of sentinel strings/`-1`, and `TryFrom` / `From` instead of lossy `as` casts
  (`as_conversions`, `cast_possible_truncation`, `cast_possible_wrap`, `cast_sign_loss`).
- **Errors & panics:** Never use `unwrap()` in production code (`unwrap_used`,
  `panic_in_result_fn`). Every `expect`/`assert!` carries a diagnostic message
  (`missing_assert_message`). Use `checked_sub` / `saturating_duration_since` for time
  (`unchecked_time_subtraction`).
- **Lint suppressions:** Prefer fixing the lint. When an exception is genuinely needed, use
  `#[expect(clippy::..., reason = "...")]` on the narrowest item (`allow_attributes`,
  `allow_attributes_without_reason`).
- **Unsafe:** `undocumented_unsafe_blocks = "deny"`, `multiple_unsafe_ops_per_block = "warn"`,
  `unsafe_op_in_unsafe_fn = "warn"`. Every `unsafe` block has a single operation and a
  `// SAFETY:` comment; wrap it in a safe module API.
- **Strings, imports & macros:** Use `format!` / `write!` instead of `+` (`string_add`). No
  wildcard imports outside `use super::*` in tests (`wildcard_imports`). No `dbg!` or `todo!`
  in committed code.

## Testing & verification

- **Unit tests:** Co-locate small pure tests in `#[cfg(test)] mod tests`; split large suites
  into `foo/tests/{domain}.rs` with shared fixtures in `support.rs`.
- **Temporary files:** Use `test_support::PrivateTempDir` for a throwaway directory and
  `test_support::TestRepo` for an empty repository, rather than a new type per module.
- **Mockable boundaries:** Inject `HttpTransport`, `secrets::MemoryStore`, and virtual `Clock`
  so OAuth/auth flows unit-test without network or keychain access.
- **IPC & runtime tests:** `commands/registration_tests/` enforces 4-layer IPC registration,
  `SYNC_BY_DESIGN`, `LOCAL_ONLY` vs remote split, and Tauri-free `git/`. `tauri::test::mock_builder`
  tests state-bound commands against a headless `MockRuntime`.
- **Mac-only keychain check:** After bumping `keyring`, run
  `cargo test --lib keyring_ -- --ignored` on macOS.
- **Verification gate** (run from `src-tauri/`):
  ```bash
  cargo fmt --all -- --check
  cargo clippy --all-targets --all-features -- -D warnings
  cargo clippy --all-targets --no-default-features --features agent -- -D warnings
  cargo test --lib
  cargo test --no-default-features --features agent --lib -- agent:: commands:: secrets::
  ```
