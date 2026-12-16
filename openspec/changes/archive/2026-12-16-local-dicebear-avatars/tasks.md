# Tasks

## 1. Dependencies, Chunking & Governance

- [x] 1.1 Install `@dicebear/core` and `@dicebear/styles` in `GitLane/package.json` with `bun add` and verify `bun install` and `bun audit` succeed cleanly.
- [x] 1.2 Add a `vendor-dicebear` code-splitting group for `/node_modules[\\/]@dicebear[\\/]core[\\/]/` (excluding `@dicebear/styles` so each CC0 style JSON splits into its own lazy chunk) in `GitLane/vite.config.ts`, and verify `bun run build` emits separate async chunks with no DiceBear preload in `dist/index.html`.
- [x] 1.3 Document `@dicebear/core` (MIT) and the curated CC0 1.0 `@dicebear/styles` subset, the `/lite` closed-registry safety invariant, and the new `gitlane.ui` persisted keys in `GitLane/docs/tauri-plugin-decisions.md`; verify the persistence inventory and dependency record match the design.

## 2. Pure Avatar & DiceBear Core (`src/lib/`)

- [x] 2.1 Create `GitLane/src/lib/commitAvatars.ts` with `COMMIT_AVATAR_STYLES`, `DICEBEAR_AVATAR_STYLES`, `CommitAvatarStyle`, `DiceBearStyleId`, `DEFAULT_COMMIT_AVATAR_STYLE`, `normalizeAvatarIdentityKey`, `resolveAvatarSeed`, `randomAvatarSeed`, and sanitizers (`sanitizeCommitAvatarStyle`, `sanitizeAvatarSeed`, `sanitizeIdentityAvatarSeeds`), plus unit tests in `GitLane/src/lib/commitAvatars.test.ts` covering defaults, email normalization, missing-email fallback, global vs per-identity seed precedence, length caps, and corrupt-value sanitization (`bunx vitest run src/lib/commitAvatars.test.ts`).
- [x] 2.2 Create `GitLane/src/lib/dicebearAvatar.ts` with the closed 7-style CC0 dynamic loader map (`thumbs`, `pixel-art`, `identicon`, `shapes`, `rings`, `glass`, `lorelei`), `@dicebear/core/lite` lazy loader, subscriber notifications (`subscribeDiceBearStyles`), `ensureDiceBearStyleLoaded`, and bounded O(1) LRU `diceBearAvatarDataUri(style, seed)` returning deterministic `data:image/svg+xml` URIs at `size: 96`, plus unit tests in `GitLane/src/lib/dicebearAvatar.test.ts` verifying deterministic output, zero `fetch`/network usage, all 7 curated styles loading cleanly, and LRU eviction (`bunx vitest run src/lib/dicebearAvatar.test.ts`).

## 3. UI Store Persistence & Sanitization (`src/store/`)

- [x] 3.1 Extend `AppearanceSlice` in `GitLane/src/store/ui/appearance.ts` with `commitAvatarStyle` (default `"initials"`), `commitAvatarSeed` (default `""`), `identityAvatarSeeds` (default `{}`), `setCommitAvatarStyle`, `setCommitAvatarSeed`, and `setIdentityAvatarSeed` (normalized email keys, deleting cleared entries), add all three to `PERSISTED`, re-export types/sanitizers in `GitLane/src/store/ui/exports.ts`, and sanitize all three in `GitLane/src/store/ui.ts`'s `merge()`.
- [x] 3.2 Add store tests in `GitLane/src/store/ui.test.ts` verifying defaults, persistence in `persistedUiState`, email key normalization/clearing for `setIdentityAvatarSeed`, and safe degradation of corrupt persisted values (`bunx vitest run src/store/ui.test.ts`).

## 4. Canvas Bitmap Cache & Graph Rendering (`src/features/graph/`)

- [x] 4.1 Create `GitLane/src/features/graph/commitAvatarImages.ts` (bounded 256-entry LRU `HTMLImageElement` cache with evicted-entry handler detachment and coalesced repaint notifications) and `GitLane/src/features/graph/useCommitAvatarImages.ts`, plus unit tests in `GitLane/src/features/graph/commitAvatarImages.test.ts` covering async decode notification, failed-decode fallback to `null`, LRU eviction at cap, and notification coalescing (`bunx vitest run src/features/graph/commitAvatarImages.test.ts`).
- [x] 4.2 Update `GitLane/src/features/graph/commitNodePainter.ts` to accept `humanImage: HTMLImageElement | null` on `DrawCommitNodeOptions` and `fullBleed?: boolean` on `CommitNodeBadge`, painting the clipped image over the identity-colour disc when ready while preserving initials fallback, agent marks, `+N` badges, and hollow merge rings; add painter unit tests in `GitLane/src/features/graph/commitNodePainter.test.ts` (`bunx vitest run src/features/graph/commitNodePainter.test.ts`).
- [x] 4.3 Wire `commitAvatarStyle`, `commitAvatarSeed`, `identityAvatarSeeds`, `useCommitAvatarImages`, and `getOrLoadCommitAvatarImage` into `GitLane/src/features/graph/GraphLayer.tsx` (keeping `GraphLayer.tsx` ≤ 400 lines) for human commit nodes and single human co-author badges, and verify existing + new graph tests pass (`bunx vitest run src/features/graph/GraphLayer.test.tsx`).

## 5. Cross-Surface DOM Avatars (`src/hooks/`, `src/features/`, `src/components/chrome/`)

- [x] 5.1 Create `GitLane/src/hooks/useCommitAvatarUri.ts` subscribing narrowly to `useUi` avatar prefs and `subscribeDiceBearStyles` via `useSyncExternalStore`, returning the deterministic `data:` URI (or `null` when `initials` or loading), with unit tests in `GitLane/src/hooks/useCommitAvatarUri.test.tsx` (`bunx vitest run src/hooks/useCommitAvatarUri.test.tsx`).
- [x] 5.2 Update `PersonAvatar` in `GitLane/src/features/changes/CommitPeople.tsx` (covering trailer People rows, `SelectionCommitList.tsx`, and `CommitSummaryCard.tsx`), reuse `PersonAvatar` in `CommitMeta` inside `GitLane/src/features/changes/CommitInspector.tsx`, and update `PersonBadge` in `GitLane/src/features/graph/commit-row/NodeHoverCard.tsx` so human authors and co-authors render full-bleed procedural avatars when active while AI agents keep padded bundled marks; add/update tests in `GitLane/src/features/graph/commit-row/NodeHoverCard.test.tsx` and commit-people/inspector tests (`bunx vitest run src/features/graph/commit-row/NodeHoverCard.test.tsx`).

## 6. Settings UI & Localization (`src/components/chrome/settings/`, `src/lib/i18n/`)

- [x] 6.1 Extract `GitLane/src/components/chrome/settings/CommitNodesSection.tsx` from `GitLane/src/components/chrome/settings/GeneralPanel.tsx` with the Commit icons switch, Avatar style selector + live circular preview, and Global avatar seed input + Random/Clear controls (disabled appropriately when Commit icons are off or style is Initials); update `GitLane/src/components/chrome/settings/GeneralPanel.test.tsx` to cover style selection, global seed entry/randomization/clearing, disabled states, and persistence (`bunx vitest run src/components/chrome/settings/GeneralPanel.test.tsx`).
- [x] 6.2 Create `GitLane/src/components/chrome/settings/identities-panel/AvatarSeedPicker.tsx` (matching `GraphColorPicker.tsx`'s `useFixedPopover`, `z-[90]`, and `onMouseDown` stopPropagation contract) with live avatar preview, seed input, Random button, and Reset to default action; wire it alongside `GraphColorPicker` and update the 38 px avatar preview tile in `GitLane/src/components/chrome/settings/identities-panel/ProfileRow.tsx` and `ThisComputerRow.tsx`, plus tests in `GitLane/src/components/chrome/settings/identities-panel/AvatarSeedPicker.test.tsx` (`bunx vitest run src/components/chrome/settings/identities-panel/AvatarSeedPicker.test.tsx`).
- [x] 6.3 Add all new `general.commitNodes.*` and `identities.avatarSeed.*` translation keys to all 6 shipped locales (`en`, `zh-CN`, `de`, `es`, `fr`, `ru`) under `GitLane/src/lib/i18n/locales/*/settings.json` and verify the i18n parity test suite passes (`bunx vitest run src/lib/i18n`).

## 7. Integration & Definition-of-Done Verification

- [x] 7.1 Run `bun check`, `bun run lint`, `bun run sizes`, `bun run cycles`, `bun run test`, and `bun run build` in `GitLane/` and confirm every gate passes with zero errors or baseline regressions.
- [x] 7.2 Inspect `GitLane/dist/index.html` and build output to verify `vendor-dicebear` and `@dicebear/styles` JSON chunks are not preloaded on initial entry and that `src-tauri/tauri.conf.json` CSP tests (`bunx vitest run src/components/ui/markdownCsp.test.ts`) pass unchanged.
