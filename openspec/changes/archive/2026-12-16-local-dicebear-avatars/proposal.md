# Proposal

**Jira key:** None (tracked in GitHub issue #747).
**Processes touched:** Frontend only (`src/`, `package.json`, `vite.config.ts`) + `docs/tauri-plugin-decisions.md`. No Rust changes, no new or modified Tauri IPC commands, no Tauri plugin changes, and no CSP changes.
**Spec path:** `openspec/specs/graph/commit-avatars/spec.md` (new capability).

## Why

Commit nodes and commit-author surfaces currently represent every human author as a coloured disc with 1–2 initials. In repositories with many contributors — especially in air-gapped or intranet environments where external avatar services are unreachable and sending author emails off-machine is unacceptable — initials on a small colour palette are visually monotonous and hard to distinguish at a glance. Users also have no way to tune the look of their own generated avatar without changing their Git email.

## What Changes

- Add 100% local, zero-network, deterministic SVG avatar generation powered by `@dicebear/core/lite` and curated CC0 1.0 style definitions from `@dicebear/styles`, loaded lazily on demand so the default startup bundle pays zero DiceBear cost.
- Introduce a human commit-avatar style preference under **Settings → General → Commit nodes** with **Initials** kept as the default, alongside a curated set of CC0 1.0 styles legible at 20–26 px: **Thumbs**, **Pixel Art**, **Identicon**, **Shapes**, **Rings**, **Glass**, and **Lorelei** (each style JSON lazy-loaded when selected).
- Add configurable avatar seed customization in two places:
  - A **global seed** field (with a **Random** button and clear/reset behaviour) in **Settings → General → Commit nodes** next to the style selector, shifting all email-derived avatars deterministically when non-empty.
  - A **per-identity seed** override in **Settings → Identities** (alongside the existing Graph colour control on both saved profiles and the global git identity row), keyed by normalized email, so a user can tune their own avatar without shifting other authors.
- Render the selected DiceBear avatar consistently across every commit-author surface while preserving existing precedence and layout invariants:
  - Graph commit nodes (keeping the "Author on the dot" ring/gap geometry and bounded LRU bitmap cache so large histories never grow image memory unboundedly).
  - Single human co-author companion badges on commit nodes (multi co-authors keep `+N`; known AI agents keep their bundled marks).
  - Node hover card, Commit inspector author block, Commit People trailer rows, multi-commit selection list, file history/blame summary card, and Settings → Identities previews.
  - Known commit agents (`KNOWN_COMMIT_AGENTS`), unknown automation fallbacks (`[bot]`, etc.), and hollow merge-commit junction rings remain unchanged.
- Add localized UI strings for all new settings controls across all shipped locales (`en`, `zh-CN`, `de`, `es`, `fr`, `ru`) with full key/placeholder parity.
- Document `@dicebear/core`, `@dicebear/styles`, and the new persisted UI keys in `docs/tauri-plugin-decisions.md`.

## Non-goals

- Fetching remote avatars from Gravatar, Cravatar, GitHub, GitLab, Bitbucket, or any other network endpoint (zero network requests is a hard invariant).
- Persisting generated SVG or PNG avatar caches to disk or adding Rust-side avatar generation / Tauri IPC commands.
- Bundling non-CC0 / attribution-required or custom-license DiceBear styles (such as `adventurer` or `bottts`) or arbitrary user-supplied style JSON definitions.
- Replacing bundled AI co-worker marks (`KNOWN_COMMIT_AGENTS`), merge-commit hollow rings, or pull-request forge avatars (`ReviewersRow`).
- Adding a per-commit or per-repository avatar style override.

## Capabilities

### New Capabilities
- `graph/commit-avatars`: Local deterministic commit-author avatar rendering (style selection, lazy on-demand CC0 style loading, global and per-identity seed overrides, bounded canvas bitmap caching, and cross-surface visual consistency).

### Modified Capabilities
- *(none)*

## Impact

- **Dependencies:** Adds `@dicebear/core` (using the `@dicebear/core/lite` entry) and `@dicebear/styles` (importing only the 7 curated CC0 JSON style files via dynamic `import()`). Configured in `vite.config.ts` so DiceBear code and style JSONs stay off the initial entry bundle when `avatarStyle === "initials"`.
- **State & persistence:** Extends `AppearanceSlice` in `src/store/ui/appearance.ts` (copying `showCommitNodeIcons` and `identityColors`/`setIdentityColor`) with `commitAvatarStyle`, `commitAvatarSeed`, and `identityAvatarSeeds`, sanitized in `src/store/ui.ts`'s `merge()` and persisted in `gitlane.ui` `localStorage`.
- **Existing patterns to reuse:**
  - `src/features/graph/commitAgentImages.ts` + `src/features/graph/useCommitAgentImages.ts` + `src/features/graph/commitNodePainter.ts` for async `HTMLImageElement` decoding, repaint invalidation, and circular clipped canvas painting.
  - `src/lib/commitAgents.ts` (`commitNodeIdentity`, `personVisual`) and `src/features/changes/CommitPeople.tsx` (`PersonAvatar`) as the single visual resolver across DOM surfaces.
  - `src/components/chrome/settings/GeneralPanel.tsx` (`Commit nodes` card) and `src/components/chrome/settings/identities-panel/GraphColorPicker.tsx` (`useFixedPopover` + `onMouseDown` stop-propagation popover pattern).
- **Security, secrets, auth & IPC:**
  - **No secrets or auth impact:** Provider tokens never enter JS/Zustand; only non-secret UI preferences (`commitAvatarStyle`, `commitAvatarSeed`, `identityAvatarSeeds` keyed by email) persist in `gitlane.ui`, matching `identityColors`.
  - **No IPC or CSP surface change:** `src-tauri/tauri.conf.json` already allows `img-src 'self' data:` and no new Tauri commands or plugins are added.
  - **Safe use of `@dicebear/core/lite`:** `/lite` omits runtime JSON-schema validation, so style inputs MUST remain strictly closed to the 7 curated static `@dicebear/styles/*.json` modules bundled at build time — never user-supplied or fetched JSON. Generated SVG data URIs are rendered exclusively via `<img>` / `HTMLImageElement` (never `dangerouslySetInnerHTML`), preventing script execution even if a seed contains HTML/SVG metacharacters.
