# Proposal

- **Jira:** None (tracked on GitHub: [Siomkin/GitLane#680](https://github.com/Siomkin/GitLane/issues/680))
- **Process:** Frontend only (`src/` + docs; no Rust, no Tauri IPC, no Tauri plugin or capability changes)
- **Specs:** New capability `openspec/specs/chrome/localization/spec.md`

## Why

GitLane's entire desktop UI is currently hardcoded in English across ~340 components, stores, and formatters, creating unnecessary friction for non-English-speaking developers during high-frequency git workflows (staging, rebasing, cherry-picking, stashing, conflict resolution, pull requests). Issue #680 requests multilanguage (i18n) infrastructure starting with Simplified Chinese (`zh-CN`) and an extensible structure so Traditional Chinese (`zh-TW`) and additional community translations can be added cleanly.

## What Changes

- **i18n runtime & catalog architecture:** Introduce `i18next` and `react-i18next` with namespace-partitioned JSON translation catalogs (`en` bundled synchronously as the canonical fallback; non-English locales such as `zh-CN` loaded via Vite dynamic imports and registered through a single typed locale registry).
- **Language preference & OS auto-detection:** Persist a user language preference (`"system"` default, or an explicit supported locale code such as `"en"` or `"zh-CN"`) in the `gitlane.ui` Zustand store, following the exact pattern established by `lib/theme.ts` + `hooks/useResolvedTheme.ts` + `store/ui/appearance.ts`. Resolve `"system"` against `navigator.languages` / `navigator.language`, update `<html lang>` live, and fall back gracefully to English for unknown, unsupported, or corrupt stored values.
- **Settings UI switcher:** Add a **Language** selector in Settings → General (`GeneralPanel.tsx`) listing **System (Auto)** plus each registered language by its native autonym (e.g. `English`, `简体中文`), applying changes immediately without restarting the app.
- **Full frontend string extraction & `zh-CN` translation:** Extract all user-facing frontend copy into typed i18n namespaces — chrome, settings, onboarding, branch navigator, commit graph, working changes & commit composer, diff/review/stacked review, conflict resolution, pull requests, worktrees/stashes/recovery, repo file editor, terminal/AI actions, toasts & `lib/gitError.ts` friendly messages, and locale-aware date/number/relative-time formatting (`lib/relativeTime.ts` and `Intl` formatters) — and ship a complete, git-terminology-reviewed Simplified Chinese (`zh-CN`) catalog.
- **Catalog parity & contributor guardrails:** Add automated tests verifying `zh-CN` (and any future locale) key parity and interpolation-placeholder parity against `en`, plus a concise contributor translation guide and git-terminology glossary (`docs/i18n.md`) and a dependency record entry in `docs/tauri-plugin-decisions.md`.

## Capabilities

### New Capabilities

- `chrome/localization`: User-selectable interface language (`system` auto-detection or explicit locale), live language switching without restart, English fallback for missing keys or invalid preferences, locale-aware date/number/relative-time formatting, and an extensible locale registry shipping English (`en`) and Simplified Chinese (`zh-CN`).

### Modified Capabilities

<!-- None. No existing capability's requirements change; existing UI copy is externalized to translation catalogs while preserving behavior. -->

## Non-goals

- **Rust / native chrome localization:** Rebuilding the macOS native app menu (`src-tauri/src/lib.rs`, `quit_menu.rs`) or translating Rust-side panic/stderr strings is deferred to a separate change.
- **Raw git / forge CLI output:** Git subprocesses stay pinned to `LC_MESSAGES=C` (`src-tauri/src/git/write/cli/command.rs`) so GitLane's deterministic output parsers (`mergeOutcome.ts`, `classify.rs`) never break under localized git installations. Raw hook stderr and CLI output remain verbatim.
- **User-authored content and AI prompts:** Commit messages, branch/tag/file names, PR titles/bodies, user-configured agent prompts, and ACP agent instructions are never translated.
- **Additional languages beyond `zh-CN`:** Traditional Chinese (`zh-TW`), Japanese, German, etc. are not bundled in this change; the registry and docs make adding them a self-contained catalog PR.
- **RTL layout mirroring:** Right-to-left layout adjustments (e.g. Arabic/Hebrew) are out of scope until an RTL locale is added.
- **Landing site (`Landing/`):** `gitlane.space` localization is a separate repository concern and untouched here.

## Impact

- **Dependencies:** Adds `i18next` and `react-i18next` to `package.json` (pure JS/TS runtime dependencies — no Rust crates, no Tauri plugins, no capabilities, no CSP changes). Logged in `docs/tauri-plugin-decisions.md`.
- **Frontend modules:**
  - Precedent to copy: `src/lib/theme.ts` + `src/hooks/useResolvedTheme.ts` + `src/store/ui/appearance.ts` + `src/components/chrome/settings/GeneralPanel.tsx`.
  - New `src/lib/i18n/` module (locale registry, pure resolution helper, i18next instance, TypeScript resource type augmentation, and `locales/{en,zh-CN}/*.json` namespaces).
  - Updates `src/store/ui/appearance.ts` (and `src/store/ui.ts` re-exports/merge sanitization + `src/store/ui.test.ts` persisted-key contract).
  - Updates `src/lib/relativeTime.ts`, `src/lib/gitError.ts`, `src/lib/shortcuts.ts`, `src/lib/accent.ts`, `src/store/ui/toasts.ts`, and user-facing strings across `src/app-shell/`, `src/components/`, `src/features/`, and `src/store/`.
  - Updates `src/test/setup.ts` and `src/test/setup.node.ts` so tests deterministically initialize English (`en`) regardless of the runner's OS locale.
- **Secrets / Auth / IPC risk:** None. No Tauri IPC commands are added or modified, no secrets or credentials are touched, and the language preference is a non-secret UI preference stored alongside `theme`/`accent`/`density` in `localStorage` (`gitlane.ui`).
- **Bundle & file-size constraints:** `en` JSON namespaces load statically for synchronous first paint (no flash of untranslated keys); non-English catalogs (`zh-CN`) split into lazy Vite chunks loaded on demand. JSON files sit outside `check-file-sizes.mjs` (`.ts`/`.tsx`/`.rs`), and namespace splitting keeps every catalog file small and reviewable.
