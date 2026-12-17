# Tasks

## 1. Rust Backend & Remote Tag Transport

- [ ] 1.1 Add `run_transport_stdout` in `src-tauri/src/git/write/remotes/transport.rs` backed by `cli::run_git_env_stdout`, and verify `(cd src-tauri && cargo check)` passes.
- [ ] 1.2 Implement `src-tauri/src/git/write/remotes/remote_tags.rs` (`list_remote_tags` running `git ls-remote --tags --quiet <remote>`, validating remote with `ensure_operand` and rejecting `.`, parsing `<hex-oid>\trefs/tags/<name>` and `^{}` peeled lines, capping at `MAX_REMOTE_TAGS = 5_000` with `truncated`), add unit tests covering lightweight/annotated tags, stderr banner resilience, option/`.` rejection, and truncation, and verify `(cd src-tauri && cargo test remote_tags)` passes.
- [ ] 1.3 Add `RemoteTagEntry` and `RemoteTagList` (`#[serde(rename_all = "camelCase")]`) in `src-tauri/src/git/types/refs.rs` and re-export `list_remote_tags` from `src-tauri/src/git/write/remotes.rs`, verifying `(cd src-tauri && cargo check)` passes.
- [ ] 1.4 Add `#[cfg_attr(feature = "desktop", tauri::command)] pub async fn list_remote_tags` in `src-tauri/src/commands/remotes.rs` (using `blocking`, `transport_cred` with `RemoteTransportDirection::Fetch`, and default-remote fallback rejecting `.`), register it in `src-tauri/src/lib.rs` `generate_handler!`, and register `remotes::list_remote_tags(path, remote, auth)` in `src-tauri/src/agent/dispatch.rs` `REMOTE_COMMANDS`; verify `(cd src-tauri && cargo test registration_tests)` passes.

## 2. Frontend IPC Types, Schemas & API Wrapper

- [ ] 2.1 Add `RemoteTagEntry` and `RemoteTagList` TypeScript types in `src/lib/api/git/types/refs.ts` and Zod `remoteTagListSchema` in `src/lib/api/schemas/refs.ts` (exported from `schemas/index.ts`), verifying `bun check` passes.
- [ ] 2.2 Add `remotesApi.listRemoteTags(path, remote?, auth?)` in `src/lib/api/git/remotes.ts` validated through `parse(remoteTagListSchema, ...)`, and verify `bun run test src/lib/api/parseCoverage.test.ts` passes.

## 3. Pure Classification & Session Store Probe

- [ ] 3.1 Create `src/lib/tagRemoteStatus.ts` with `TagRemoteStatus` (`"synced" | "localOnly" | "diverged" | "unknown"`), `classifyTagRemoteStatus` (exact OID + peeled fallback + truncation-safe `"unknown"`), and `splitRemoteRefName` (longest configured remote match via `remoteNameForUpstream`, first-`/` fallback), plus unit tests in `src/lib/tagRemoteStatus.test.ts`; verify `bun run test src/lib/tagRemoteStatus.test.ts` passes.
- [ ] 3.2 Add `RemoteTagsState` and `remoteTags` field to `RepoDataState` (`src/store/repoTypes/data.ts`), reset it on repo switch in `repoDataWipe` / `publishRepoSwitch`, and declare `refreshRemoteTags` in `RepoActions` (`src/store/repoTypes/actions.ts`), verifying `bun check` passes.
- [ ] 3.3 Implement `src/store/repoTagRemoteStatus.ts` (coalesced read-only probe outside `trackNet`, repo-owner & default-remote guards, silent error handling, and optimistic helpers `recordRemoteTagPushed` / `recordRemoteTagDeleted`), wire it into `useRepo`, trigger post-`fetch` refresh in `src/store/repoWriteActions/remotes.ts` (foreground + quiet auto-fetch), and apply optimistic updates in `src/store/repoWriteActions/tags.ts` (`pushTag`, `deleteTag(..., alsoRemote=true)`); add unit tests in `src/store/repoTagRemoteStatus.test.ts` and verify `bun run test src/store/repoTagRemoteStatus.test.ts` passes.

## 4. Graph Ref Pills, Tokens & Unified Iconography

- [ ] 4.1 Add light and dark remote-pill CSS tokens (`--pill-remote-bg`, `--pill-remote-bd`, `--pill-remote-text`, `--pill-remote-prefix`, `--pill-remote-chip-bg`) in `src/App.css` and document them in `DESIGN.md`, verifying `bun run build` compiles CSS cleanly.
- [ ] 4.2 Update `src/features/graph/commit-row/refs/pills/refPillModel.ts`, `RefPill.tsx`, `CombinedRefPill.tsx`, and `PillGlyph.tsx` to: apply remote-pill tokens, render dimmed `<remote>/` prefixes on remote branch pills, strengthen non-current `CombinedRefPill` remote chip contrast, surface tag remote status (`synced` cloud, `localOnly` dashed border + subtle local indicator, `diverged` warning, `unknown` unchanged) via a narrow tag-only store hook, and replace inline SVGs with shared icons from `src/components/ui/icons.tsx`; update and expand `refPillModel.test.ts` and `RefPill.test.tsx` and verify `bun run test src/features/graph/commit-row/refs` passes.
- [ ] 4.3 Update `src/components/chrome/overlays/dialogs/RefChip.tsx` to style `kind === "remote"` with the remote-pill tokens and shared `CloudIcon`, and update `src/components/navigation/branch-navigator/rows/RowGlyph.tsx` to use shared `CloudIcon` from `src/components/ui/icons.tsx`; verify existing `RefChip` and navigator row tests pass.

## 5. Tag Context Menu & Branch Navigator Surfaces

- [ ] 5.1 Add optional `emphasis?: "accent"` (or equivalent non-destructive emphasis) support to `MenuItem` in `src/components/chrome/overlays/shared.tsx`, create `TagContextStatusHeader.tsx` alongside `TagContextMenu.tsx`, and update `TagContextMenu.tsx` to lazily query remote tags when `idle`, render the status header (`synced` / `localOnly` / `diverged` / loading / unavailable + Retry), and emphasize the Push action for `localOnly` or `diverged` tags; add component tests in `TagContextMenu.test.tsx` and verify they pass.
- [ ] 5.2 Create compact `TagStatusBadge.tsx` and `TagRemoteRefreshButton.tsx` in `src/components/navigation/branch-navigator/`, render tag remote status on `RowKind.Tag` in `BranchRow.tsx`, and expose the right-aligned refresh control in the `All` view's `Tags` `SectionHeader` and atop the dedicated `Tags` category tab (`navItems.ts`, `BranchNavigator.tsx`) independently of section collapse; update `navItems.test.ts`, `rows.test.tsx`, and `BranchNavigator.test.tsx` and verify `bun run test src/components/navigation/branch-navigator` passes.

## 6. Localization & End-to-End Verification

- [ ] 6.1 Add all new UI strings (tag remote status labels, tooltips, menu status header, retry/refresh labels) across all 6 locale catalogs (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`) under `src/lib/i18n/locales/`, and verify `bun run test src/lib/i18n/catalogParity.test.ts` passes.
- [ ] 6.2 Run full frontend gates (`bun check`, `bun run lint`, `bun run test`, `bun run test:coverage && bun run coverage`, `bun run sizes`, `bun run cycles`, `bun run build`) and verify all pass cleanly.
- [ ] 6.3 Run full Rust gates (`(cd src-tauri && cargo check)`, `(cd src-tauri && cargo fmt --all -- --check)`, `(cd src-tauri && cargo clippy --all-targets --all-features -- -D warnings)`, `(cd src-tauri && cargo clippy --all-targets --no-default-features --features agent -- -D warnings)`, `(cd src-tauri && cargo test)`) and verify all pass cleanly.
- [ ] 6.4 Smoke-test live via `bun run tauri dev` on a repo with a remote, local-only tag, pushed tag, diverged tag, and local/remote branches in both light and dark themes, confirming zero network query on open, status updates after fetch/push/delete/context-menu/refresh, and clear local vs. remote pill contrast.
