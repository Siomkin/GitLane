# Tasks

## 1. Rust: stash rename

- [x] 1.1 Create `src-tauri/src/git/write/stash_rename.rs` with `stash_rename(repo, oid, message)` per design (lock, resolve by oid, read tree/parents/identity/dates/subject, normalise name, build `On <b>: <name>` subject, `commit-tree --no-gpg-sign` with preserved `GIT_AUTHOR_*`/`GIT_COMMITTER_*`, `stash store -m`, drop old by oid; unchanged subject is a no-op; empty name is an error). Register it in `git/write/mod.rs`. Verify `(cd src-tauri && cargo check)`.
- [x] 1.2 Add `src-tauri/src/git/write/tests/stashes/rename.rs`: relabel a default (`WIP on main:`) and a named (`On main:`) stash; list count unchanged and renamed entry is `stash@{0}`; `%ct`, tree and all parents (incl. untracked third parent) unchanged; applying after rename restores the same files; name `--all` stored literally; newline collapsed; unknown oid errors and leaves other stashes intact; empty name rejected. Verify `(cd src-tauri && cargo test stashes)` passes.

## 2. IPC wiring (four layers + remote)

- [x] 2.1 Add async `stash_rename(path, oid, message)` (wrapped in `blocking`) to `src-tauri/src/commands/commits.rs` and to `generate_handler!` in `src-tauri/src/lib.rs`. Verify `cargo check`.
- [x] 2.2 Add `commits::stash_rename(path, oid, message)` as remote-capable in `src-tauri/src/agent/dispatch.rs`. Verify `(cd src-tauri && cargo test registration_tests)` passes.
- [x] 2.3 Add `api.stashRename(path, oid, message)` to `src/lib/api/git/commits.ts`, parsing a string result. Verify `bun check`.
- [x] 2.4 Run `(cd src-tauri && cargo fmt --all -- --check && cargo clippy --all-targets --all-features -- -D warnings && cargo clippy --all-targets --no-default-features --features agent -- -D warnings)` and verify clean.

## 3. Frontend: state and action

- [x] 3.1 Add `renamingStashOid`, `startStashRename(oid)`, `endStashRename()` to the `useUi` store (menu/dialog slice). Add unit cases to `src/store/ui.test.ts` (starting one rename replaces another; `closeOverlays` leaves it alone). Verify `bun run test ui`.
- [x] 3.2 Add `renameStash(oid, message)` to `src/store/repoWriteActions/stashes.ts` via `runOp`, extend `RepoState`, add an `errors:stashes.renamed` success key. Extend `outcomes.test.ts` to assert `invoke("stash_rename", { path, oid, message })`. Verify `bun run test repoWriteActions`.

## 4. Frontend: inline rename UI

- [x] 4.1 Create `StashRenameField` (fixed branch prefix + input, pre-selected text; Enter saves when changed and non-empty, Esc/blur cancel, read-only while saving) with its own test covering Enter, Esc, blur, empty and unchanged. Verify `bun run test StashRenameField`.
- [x] 4.2 Restructure graph `StashRow` in `src/features/graph/StashRows.tsx`: root becomes `div role="button" tabIndex={0}` with the existing click/key/context-menu behaviour; add a pencil `<button aria-label>` shown on hover/focus-within that calls `startStashRename`; render `StashRenameField` when `renamingStashOid === stash.oid`. Update `StashRows.test.tsx` (pencil appears on hover/focus, click opens field, Enter calls `renameStash`, row select/keyboard nav unchanged). Verify `bun run test StashRows historyKeyboardNav`.
- [x] 4.3 Apply the same pencil + field to the navigator `StashRow` in `src/components/navigation/branch-navigator/rows.tsx`; update `rows.test.tsx` (reveal on click still works, pencil does not trigger reveal). Verify `bun run test rows`.
- [x] 4.4 Add **Rename…** to `StashContextMenu.tsx` in the inspect group after View changes; it closes the menu and calls `startStashRename(oid)`. Add a case to `StashContextMenu.test.tsx`. Verify `bun run test StashContextMenu`.
- [x] 4.5 Add i18n keys (pencil aria-label, `menus.stash.rename`, field placeholder, success/error copy) to every locale under `src/lib/i18n/locales/*/` (en, de, es, fr, ru, zh-CN). Verify the i18n parity test in `bun run test` passes.

## 5. Integration checks

- [x] 5.1 Run `bun check`, `bun run lint`, `bun run test`, `bun run build`, `bun run sizes`, `bun run cycles` and verify all pass.
- [x] 5.2 In `bun run tauri dev`: `⌘⇧S` stashes instantly with no prompt; hovering the new graph stash row shows the pencil; rename it to `login refactor half done` → row reads `On main: login refactor half done` in graph and navigator; Esc and click-away cancel; right-click → Rename… on the oldest of three stashes opens the field, saving moves it to the top of the navigator, its graph marker stays put, and Apply restores its untracked file. Verify by observation, including on a remote SSH repo.
