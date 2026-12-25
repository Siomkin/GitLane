# Tasks

## 1. Rust Implementation
- [ ] 1.1 Add `TrivialResolutionRule` and `TrivialConflictProposal` serde types in `src-tauri/src/git/types/conflicts.rs` and re-export from `src-tauri/src/git/types.rs`.
- [ ] 1.2 Implement lexical tokenizer, semantic token comparison (preserving string literals and Python/YAML indentation), 3-way token merge (`apart`), and `propose_region` in `src-tauri/src/git/conflicts/auto_resolve.rs`.
- [ ] 1.3 Wire `propose_trivial_conflict_resolutions` in `src-tauri/src/git/conflicts.rs` over parsed conflict regions from `base`/`ours`/`theirs`.

## 2. IPC Command, Registration & Remote Dispatch
- [ ] 2.1 Add `#[cfg_attr(feature = "desktop", tauri::command)] pub async fn propose_trivial_conflict_resolutions` in `src-tauri/src/commands/conflicts.rs` using `blocking(...)`.
- [ ] 2.2 Register the command in `src-tauri/src/lib.rs` `tauri::generate_handler!`.
- [ ] 2.3 Add the command to `src-tauri/src/agent/dispatch.rs`.

## 3. TypeScript API & Validation
- [ ] 3.1 Add Zod schemas in `src/lib/api/schemas/conflicts.ts` and inferred types in `src/lib/api/git/types/conflicts.ts`.
- [ ] 3.2 Add `proposeTrivialConflictResolutions` wrapper in `src/lib/api/git/conflicts.ts`.

## 4. UI & Conflict Workspace Integration
- [ ] 4.1 Extend conflict hunk decision model in `src/features/conflicts/` with optional `autoRule` metadata and `undoAllAuto` helper.
- [ ] 4.2 Add the "Auto-resolve trivial" toolbar button and `TrivialAutoResolveBar.tsx` summary strip (with rule breakdown pills and `Undo all auto`).
- [ ] 4.3 Render `rule: same` / `rule: reformat` / `rule: apart` badges with per-hunk `Inspect` and `Undo` controls in `ConflictEditor`.
- [ ] 4.4 Add localization strings in `src/i18n/locales/`.

## 5. Tests, Docs & Verification
- [ ] 5.1 Add comprehensive Rust unit tests in `src-tauri/src/git/conflicts/auto_resolve.rs` covering `same`, `reformat`, `apart`, string-literal whitespace, Python indentation, line-count changes, and semantic divergence rejection.
- [ ] 5.2 Add Vitest tests for `TrivialAutoResolveBar` and per-hunk/bulk undo in `src/features/conflicts/`.
- [ ] 5.3 Update `docs/tauri-plugin-decisions.md` if `imara-diff` is added to `Cargo.toml`.
- [ ] 5.4 Run `(cd src-tauri && cargo check && cargo fmt --all -- --check && cargo clippy --all-targets --all-features -- -D warnings && cargo clippy --all-targets --no-default-features --features agent -- -D warnings && cargo test)`.
- [ ] 5.5 Run `bun check && bun run lint && bun run test:coverage && bun run coverage && bun run sizes && bun run cycles && bun run build`.
- [ ] 5.6 Exercise the command live in `bun run tauri dev` against a fixture conflict containing trivial and manual hunks.
