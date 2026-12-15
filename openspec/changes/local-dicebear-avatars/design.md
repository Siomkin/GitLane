# Design

## Context

See [proposal.md](proposal.md) for motivation and scope, and [specs/graph/commit-avatars/spec.md](specs/graph/commit-avatars/spec.md) for behavioral requirements.

Current architecture constraints in `GitLane/`:
- **Engine / process split:** Frontend-only change. No Rust engine (`git2`, `git` CLI, or `forge::context()`), no Tauri IPC commands, no Tauri plugins, and no CSP modifications are required (`src-tauri/tauri.conf.json` already permits `img-src 'self' data: https://*.githubusercontent.com`). Graph layout remains exclusively in Rust (`src-tauri/src/git/graph.rs`); the frontend only paints nodes (`GraphLayer.tsx`, `commitNodePainter.ts`).
- **State ownership:** User-facing appearance preferences live in `useUi`'s `AppearanceSlice` (`src/store/ui/appearance.ts`), persisted to `localStorage` under `gitlane.ui` and sanitized in `src/store/ui.ts`'s `merge()`.
- **Import boundaries (`oxlint.config.ts`):** `lib/` cannot import `store/`, `hooks/`, `features/`, or `components/`; `store/` cannot import `hooks/`, `features/`, or `components/`; `hooks/` cannot import `features/` or `components/`; zero runtime import cycles (`bun run cycles`).
- **Size ceiling (`bun run sizes`, 400 lines hard max, 201–400 look band):**
  - `src/features/graph/GraphLayer.tsx`: 377 lines (must stay ≤ 400 — keep new logic in sibling modules/hooks).
  - `src/store/ui.ts`: 355 lines (only ~6 lines of sanitizer wiring in `merge()`).
  - `src/features/graph/commitNodePainter.ts`: 310 lines (~15 lines added for clipped human avatar drawing).
  - `src/components/chrome/settings/GeneralPanel.tsx`: 238 lines (extract the Commit nodes card into `CommitNodesSection.tsx` so `GeneralPanel.tsx` shrinks instead of growing).
  - `src/lib/commitAgents.ts`: 224 lines (minimal additive update to `personVisual` / `CommitNodeIdentity`).
- **Dependency governance:** Every new JS runtime dependency must be evaluated and recorded in `docs/tauri-plugin-decisions.md` (mirroring `zod` and `i18next`).

## Goals / Non-Goals

**Goals:**
- Generate deterministic local SVG avatars with zero network requests, zero disk cache, and zero startup bundle overhead while the default `initials` style is active.
- Keep canvas memory strictly bounded via an LRU cache regardless of repository history size.
- Reuse one shared identity & seed resolution path so graph nodes, single co-author badges, hover cards, commit inspector, trailer rows, multi-select, file history/blame, and Settings → Identities always show the exact same avatar for a person.
- Keep every touched file within the 400-line ceiling and preserve all `oxlint` layer boundaries.

**Non-Goals:**
- No Rust/Tauri IPC avatar pipeline or disk persistence.
- No remote image fetching or CSP widening.
- No non-CC0 / attribution-required DiceBear styles or user-uploaded style definitions.

## Decisions

### 1. Frontend `@dicebear/core/lite` + lazy `@dicebear/styles/*.json` (not Rust IPC)

- **Decision:** Install `@dicebear/core` (importing the `@dicebear/core/lite` entry) and `@dicebear/styles`, loading both the core engine and each individual CC0 style JSON lazily on first use via dynamic `import()`.
- **Curated CC0 1.0 style registry:** Closed union `CommitAvatarStyle`:
  `"initials" | "thumbs" | "pixel-art" | "identicon" | "shapes" | "rings" | "glass" | "lorelei"`.
  All 7 procedural styles are DiceBear CC0 1.0 Public Domain (compatible with GitLane's GPL-3.0-or-later license, requiring no per-style attribution banner, and legible at 20–26 px). `adventurer` (CC BY 4.0) and `bottts` (custom artist terms) are excluded.
- **Why frontend over Rust IPC:** Generating an SVG in JS takes sub-millisecond synchronous compute and produces a `data:image/svg+xml;charset=utf-8,...` URI directly consumable by both DOM `<img>` tags and canvas `HTMLImageElement`s. Routing through Rust would add per-author async IPC round-trips, serialization overhead, and a new command across all 4 IPC layers (plus remote SSH agent classification) with no benefit.
- **Why `/lite` is safe here:** `@dicebear/core/lite` (~14 kB gzip vs ~30 kB for full) omits runtime JSON-schema validation. Because GitLane passes only a closed map of 7 build-time-bundled `@dicebear/styles/*.json` definitions (never external or user-provided JSON) and renders output exclusively via `<img src>` / `HTMLImageElement.src` (never `dangerouslySetInnerHTML`), SVG scripts cannot execute and style definitions are trusted build artifacts.
- **Vite code splitting (`vite.config.ts`):** Add a `vendor-dicebear` group matching only `/node_modules[\\/]@dicebear[\\/]core[\\/]/` (priority 20) and a per-style `dicebear-styles` group (priority 25) naming each `@dicebear/styles/dist/<name>.min.json` as `dicebear-style-<name>`. That places `@dicebear/core/lite` in one lazy chunk and emits each CC0 style JSON as its own on-demand chunk so default `initials` users preload zero DiceBear bytes on startup and normal app sessions load only the single active style chunk (matching the `vendor-terminal` / `vendor-markdown` pattern in `docs/rules/architecture-rules-react.md`). Opening **Settings → Appearance → Commit nodes** with a procedural style active renders the 4×2 live style preview grid, which intentionally loads the remaining 6 CC0 style chunks on demand so users can compare all styles live with their own seed.

### 2. Pure module split: `src/lib/commitAvatars.ts` vs `src/lib/dicebearAvatar.ts`

- **Decision:** Split avatar preferences/seed math from the DiceBear runtime loader:
  - `src/lib/commitAvatars.ts` (zero external dependencies): exports `COMMIT_AVATAR_STYLES`, `DICEBEAR_AVATAR_STYLES`, `CommitAvatarStyle`, `DiceBearStyleId`, `CommitAvatarPrefs`, `DEFAULT_COMMIT_AVATAR_STYLE = "initials"`, `normalizeAvatarIdentityKey`, `resolveAvatarSeed`, `randomAvatarSeed`, and sanitizers (`sanitizeCommitAvatarStyle`, `sanitizeAvatarSeed`, `sanitizeIdentityAvatarSeeds`). Imported safely by `store/ui/appearance.ts` and `store/ui.ts` at startup without pulling any DiceBear code.
  - `src/lib/dicebearAvatar.ts`: owns the closed `STYLE_LOADERS` dynamic-import map, cached `Style` instances (at most 7), subscriber notification (`subscribeDiceBearStyles`), `ensureDiceBearStyleLoaded(style)`, and synchronous `diceBearAvatarDataUri(style, seed)` backed by an O(1) Map-based LRU cache (`MAX_SVG_URI_ENTRIES = 512`, `size: 96` for crisp 2× Retina rendering).
- **Seed composition rule:**
  - `idKey = (email || name || "").trim().toLowerCase()`.
  - `override = identitySeeds?.[idKey]?.trim() || ""`.
  - `effectiveCustom = override || globalSeed.trim()`.
  - `effectiveSeed = effectiveCustom ? `${idKey}#${effectiveCustom}` : idKey`.
  - Max sanitized seed length: 128 characters.

### 3. State persistence in `useUi` (`src/store/ui/appearance.ts`)

- **Decision:** Extend `AppearanceSlice` (the existing owner of `showCommitNodeIcons` and `identityColors`) with:
  - `commitAvatarStyle: CommitAvatarStyle` (default `"initials"`)
  - `commitAvatarSeed: string` (default `""`)
  - `identityAvatarSeeds: Record<string, string>` (default `{}`)
  - Actions: `setCommitAvatarStyle`, `setCommitAvatarSeed`, `setIdentityAvatarSeed(email, seed: string | null)` (normalizes email key via `trim().toLowerCase()`, deletes key when empty/`null`, mirroring `setIdentityColor`).
- Add all three keys to `PERSISTED` in `src/store/ui/appearance.ts`, re-export types/sanitizers through `src/store/ui/exports.ts`, and sanitize all three inside `src/store/ui.ts`'s `merge()` so corrupt stored data degrades safely without a store schema migration bump.

### 4. Bounded LRU canvas bitmap cache & repaint coalescing

- **Decision:** Add `src/features/graph/commitAvatarImages.ts` and `src/features/graph/useCommitAvatarImages.ts`, mirroring `commitAgentImages.ts` / `useCommitAgentImages.ts`, with a hard LRU cap of `MAX_AVATAR_BITMAPS = 256` entries keyed by `${style}\0${effectiveSeed}`.
- **Lifecycle:**
  - `getOrLoadCommitAvatarImage(style, effectiveSeed)` returns the decoded `HTMLImageElement` on a ready hit (refreshing Map recency), or `null` while loading/failed/unloaded (triggering async decode on miss when the SVG data URI is available).
  - Evicted entries detach `onload`/`onerror` callbacks so stale decodes cannot notify after eviction.
  - Decode notifications coalesce through `queueMicrotask` (or `requestAnimationFrame` when available, with microtask fallback) so decoding an entire viewport of ~30 rows triggers one canvas repaint instead of 30.
  - `useCommitAvatarImages(enabled, style)` triggers `ensureDiceBearStyleLoaded(style)` when `enabled && style !== "initials"` and subscribes to both `subscribeDiceBearStyles` and `subscribeCommitAvatarImages`, returning a `revision` counter that `GraphLayer.tsx` adds to its `useEffect` dependency array.
- **Canvas painting (`commitNodePainter.ts`):**
  - Keep `identityColor` disc fill behind every human node and single human co-author badge so transparent-background styles harmonize with the author's identity colour and loading/failed images seamlessly show initials with no blank circle.
  - Extend `DrawCommitNodeOptions` with `humanImage: HTMLImageElement | null` and `CommitNodeBadge` with `fullBleed?: boolean`. When `humanImage` is ready, clip to the full node circle and `drawImage`; otherwise paint initials unchanged. When `badge.count === 1 && badge.image`, clip to `badgeRadius` if `badge.fullBleed` (human procedural avatar) or `badgeRadius * 0.8` otherwise (AI agent glyph).
  - Merge commits, `showCommitNodeIcons === false`, known AI agents, and unknown automation fallbacks stay completely untouched.

### 5. Cross-surface DOM consistency via `useCommitAvatarUri` & `PersonAvatar`

- **Decision:** Add a thin hook `src/hooks/useCommitAvatarUri.ts` (respecting `hooks/` import rules: imports only `lib/` and `store/`) that reads `commitAvatarStyle`, `commitAvatarSeed`, and `identityAvatarSeeds` from `useUi`, ensures the active style chunk is loaded via `useSyncExternalStore` + `subscribeDiceBearStyles`, and returns the synchronous `data:image/svg+xml;...` URI (or `null` when `initials` or still loading) for a given `(email, name)`.
- Update DOM commit-author surfaces to render full-bleed `<img src={avatarUrl} alt="" className="h-full w-full object-cover" />` when `avatarUrl` is non-null (and `iconUrl` is null, so AI agents always keep priority):
  - `PersonAvatar` in `src/features/changes/CommitPeople.tsx` (automatically covers trailer People rows, `SelectionCommitList.tsx`, and `CommitSummaryCard.tsx` for file history & blame).
  - `CommitMeta` in `src/features/changes/CommitInspector.tsx` (reuse `PersonAvatar` directly to eliminate duplicated avatar markup).
  - `NodeHoverCard.tsx` (`PersonBadge` for main author and co-author rows).
  - `ProfileRow.tsx` and `ThisComputerRow.tsx` in `src/components/chrome/settings/identities-panel/` (render procedural avatar inside the `38px` `rounded-[11px]` preview tile when `email` is present and a procedural style is active).
- Note on `showCommitNodeIcons`: today `showCommitNodeIcons` is read exclusively by `GraphLayer.tsx` (toggling commit nodes between icons/avatars and classic dots), not by `CommitInspector`, `CommitPeople`, or `NodeHoverCard`. Keeping that exact boundary avoids regressions in existing inspector/hover behaviour while `CommitNodesSection` disables the style and global seed controls whenever `showCommitNodeIcons` is off.

### 6. Settings UI placement & folder-module hygiene

- **`src/components/chrome/settings/CommitNodesSection.tsx` (new sibling to `GeneralPanel.tsx`):**
  - Extracts the `COMMIT NODES` card out of `GeneralPanel.tsx` (~238 → ~220 lines) to stay cleanly modular.
  - Houses: (1) `Commit icons` switch, (2) `Avatar style` `<Select>` with a live circular preview disc (using the global git identity email or a fallback sample email) plus an interactive 4×2 live style preview grid shown only when `showCommitNodeIcons && commitAvatarStyle !== "initials"` (preserving zero DiceBear loading under the `Initials` default), and (3) `Global avatar seed` text input + **Random** button + **Clear** button + `Settings → Identities` shortcut.
  - Disables style selector when `!showCommitNodeIcons`; disables global seed input & Random button when `!showCommitNodeIcons || commitAvatarStyle === "initials"`.
- **`src/components/chrome/settings/identities-panel/AvatarSeedPicker.tsx` (new sibling to `GraphColorPicker.tsx`):**
  - Rendered beside `GraphColorPicker` in `ProfileRow.tsx` (when `profile.email`) and `ThisComputerRow.tsx` (when `identity?.email`).
  - Reuses `useFixedPopover({ align: "right", placement: "down" })`, `z-[90]`, and `onMouseDown={(e) => e.stopPropagation()}` (proven modal-safe contract from `GraphColorPicker.tsx`).
  - Shows a 36 px live preview of the identity's avatar, a seed input, a **Random** button, a **Reset to default** button when an override is stored, and a brief note when `commitAvatarStyle === "initials"`.

## Risks / Trade-offs

- **[`lorelei.json` bundle weight]** → Mitigated by emitting each style JSON as its own lazy `dicebear-style-<name>` chunk so startup under `Initials` loads zero DiceBear bytes and normal app sessions load only the single active style chunk; all 7 style chunks only load together if the user opens the 4×2 live style gallery in **Settings → Appearance → Commit nodes** with a procedural style selected.
- **[`GraphLayer.tsx` proximity to 400-line ceiling (377 lines)]** → Mitigated by isolating cache/hook logic in `commitAvatarImages.ts` and `useCommitAvatarImages.ts` and keeping `GraphLayer.tsx` changes to ~10 lines (and if needed, extracting node-badge assembly into a small helper).
- **[Canvas thrash when many avatars decode on initial viewport paint]** → Mitigated by coalescing bitmap-ready listener notifications via microtask/rAF batching.
- **[SVG decode failure or test environment without real `Image` decoding]** → Mitigated by synchronous fallback to initials whenever `humanImage` is `null`, and explicit `clearCommitAvatarImageCache()` / injectable loader hooks for deterministic Vitest tests.
- **[`@dicebear/core/lite` skips schema validation]** → Mitigated by restricting inputs to the closed 7-entry static import map of official CC0 `@dicebear/styles/*.json` files and rendering strictly via `<img src>` / `HTMLImageElement` (never raw HTML injection).
- **[i18n parity across 6 locales]** → Mitigated by adding all new `general.commitNodes.*` and `identities.avatarSeed.*` keys to all 6 locales (`en`, `zh-CN`, `de`, `es`, `fr`, `ru`) and verifying with the i18n parity test suite.

## Migration Plan

- Purely additive persisted fields (`commitAvatarStyle`, `commitAvatarSeed`, `identityAvatarSeeds`) with defaults matching current behavior (`"initials"`, `""`, `{}`). No `gitlane.ui` persist version bump or data migration is required.
- Rollback is a clean revert; any leftover keys in `localStorage` are ignored by older builds.
