# Design

## Context

GitLane is a Tauri 2 desktop client whose React 19 / TypeScript 7 frontend (`src/`) holds ~344 non-test `.tsx` components and ~492 `.ts` modules, with all UI copy currently hardcoded in English. See [proposal.md](proposal.md) for motivation and [specs/chrome/localization/spec.md](specs/chrome/localization/spec.md) for behavioral requirements.

Relevant architectural constraints in `GitLane/`:
- **Process / engine split:** Pure frontend change. No Rust commands, no libgit2 reads, no git CLI write changes, and no forge provider changes. Git subprocesses stay pinned to `LC_MESSAGES=C` (`src-tauri/src/git/write/cli/command.rs`).
- **Lint-enforced import direction (`oxlint.config.ts`):** `lib/` < `store/` < `hooks/` < `features/` / `components/chrome/` / `navigation/` < `app-shell/`, with `components/ui/` beside `store/` (`lib/` + generic hooks only, no store imports) and zero runtime import cycles (`bun run cycles`).
- **Size ceiling (`bun run sizes`):** `scripts/file-size-baseline.json` is empty — every `.ts`, `.tsx`, and `.rs` file must remain at or under 400 lines.
- **Dependency log (`docs/tauri-plugin-decisions.md`):** Every JS dependency and persisted preference must be recorded there; CSP stays strict (`script-src 'self'`, no remote fetches).
- **Test harness (`vitest.config.ts`):** Two Vitest projects (`node` and `dom`/happy-dom) with hundreds of existing tests asserting English UI copy.

## Goals / Non-Goals

**Goals:**
- Provide type-safe, zero-flash multilanguage support in React components, Zustand stores, and pure `lib/` helpers without violating any `oxlint` layer boundary or creating import cycles.
- Persist the language preference in the existing `useUi` store (`gitlane.ui`) following the exact `lib/theme.ts` + `hooks/useResolvedTheme.ts` + `store/ui/appearance.ts` pattern.
- Keep startup bundle overhead minimal for English users by lazy-loading non-English locale chunks while guaranteeing synchronous English fallback.
- Make adding future locales (such as `zh-TW`, `ja`, `de`) a self-contained catalog + registry contribution validated automatically in CI.

**Non-Goals:**
- Native macOS menu or Rust-side string localization (deferred; no new IPC commands).
- Runtime network fetching of translation packs (all shipped catalogs are bundled locally by Vite for offline reliability and strict CSP compliance).
- Extracting a separate Zustand store for language or creating a `services/` layer.

## Decisions

### 1. Runtime & Library: `i18next` + `react-i18next`

**Choice:** Add `i18next` and `react-i18next` as runtime dependencies, initialized in `src/lib/i18n/instance.ts`.

**Rationale:**
- Works identically inside React components (`useTranslation(ns)`) and outside React in Zustand stores and `lib/` helpers (`i18n.t("ns:key")`).
- Supports JSON namespaces, pluralization (`_one` / `_other`), interpolation (`{{name}}`), and TypeScript key/variable checking via `CustomTypeOptions` module augmentation.
- Standard JSON format lowers friction for community translators (including issue #680's contributor) and external tools (Crowdin / Weblate) without custom tooling.
- Pure JS/TS: requires no Tauri plugin, capability grant, Rust crate, or CSP change (recorded in `docs/tauri-plugin-decisions.md`, matching the `zod` precedent).

**Alternatives considered:**
- *Zero-dependency custom TS i18n helper:* Smaller bundle, but would require hand-rolling plural rules, namespace loading, fallback chains, React subscription plumbing, and TypeScript key inference, while using a bespoke format less familiar to contributors.
- *`react-intl` / FormatJS:* ICU MessageFormat is heavier and less ergonomic for non-React store/helper call sites.

### 2. Layer Placement & Import-Direction Compliance

Place the i18n engine at the bottom of the dependency graph (`src/lib/i18n/`), mirroring `src/lib/theme.ts`:

```text
src/lib/i18n/
  locales.ts            # Pure types (SupportedLocale, LanguagePreference), LOCALE_METADATA,
                        # sanitizeLanguagePreference(), resolveLocale()
  en.ts                 # Static imports of locales/en/*.json (synchronous fallback bundle)
  loaders.ts            # Lazy Vite dynamic-import loaders for non-English locales (zh-CN)
  instance.ts           # Configured i18next instance, applyLocale(), getActiveLocale(), t
  format.ts             # Cached Intl.DateTimeFormat / Intl.NumberFormat helpers keyed by locale
  types.ts              # i18next CustomTypeOptions augmentation from en.ts
  locales/
    en/<ns>.json        # 12 canonical English namespace files
    zh-CN/<ns>.json     # 12 Simplified Chinese namespace files
src/hooks/
  useResolvedLanguage.ts  # Reads useUi.language + shared window "languagechange" listener;
                          # exports useResolvedLanguage() and useLanguageSync()
```

Why this fits every `oxlint` boundary:
- `src/lib/i18n/*` imports nothing from `store/`, `hooks/`, `components/`, or `features/` (`LIB_PURITY` clean).
- `src/components/ui/*` may import `react-i18next` or `@/lib/i18n` without touching any Zustand store (`UI_PURITY` clean).
- `src/store/*` and `src/lib/*` (`gitError.ts`, `relativeTime.ts`, `store/ui/toasts.ts`, `store/repoWriteActions/*`) call `i18n.t(...)` / `getActiveLocale()` at invocation time (`STORE_PURITY` and `bun run cycles` clean).

### 3. State Ownership, Persistence & Resolution

- **Store:** Extend `AppearanceSlice` in `src/store/ui/appearance.ts` with `language: LanguagePreference` (default `"system"`) and `setLanguage: (language: LanguagePreference) => void`. Add `"language"` to `PERSISTED` in `appearance.ts` and re-export `LanguagePreference` / `SupportedLocale` from `src/store/ui.ts`.
- **Sanitization:** In `src/store/ui.ts` `persist.merge`, sanitize `saved.language` through `sanitizeLanguagePreference(saved.language)` so unrecognized strings or non-strings degrade to `"system"`. `language` is NOT in `RepoSwitchReset`, so switching or closing repositories preserves it.
- **OS locale resolution (`resolveLocale`):**
  1. If preference is an explicit `SupportedLocale`, return it.
  2. Otherwise iterate `navigator.languages` (falling back to `[navigator.language]` when absent).
  3. Normalize each BCP 47 tag (lowercase, `-` separator):
     - Exact match against a supported locale wins (`en`, `zh-CN`).
     - Chinese script/region rules: `zh-hans`, `zh-hans-*`, `zh-cn`, `zh-sg`, or bare `zh` map to `"zh-CN"`. Traditional Chinese tags (`zh-hant`, `zh-hant-*`, `zh-tw`, `zh-hk`, `zh-mo`) map to `"zh-TW"` only when `"zh-TW"` is registered; while unshipped they are skipped so the next preferred language or `"en"` is chosen rather than forcing Simplified Chinese.
     - Other tags match by primary language subtag (`en-GB` → `en`).
  4. Default fallback: `"en"`.
- **External sync (`useLanguageSync`):** Mounted once in `Root.tsx` (so `RootFallback` and `App` share it). Watches `useResolvedLanguage()`, invokes `applyLocale(resolved)` using a monotonic sequence counter to drop stale async loads during rapid toggles, and sets `document.documentElement.lang = resolved`.
- **Zero-flash startup:** `src/main.tsx` resolves the initial persisted preference from `localStorage` (`gitlane.ui`) + `navigator.languages` before `ReactDOM.createRoot(...).render(...)`; if the resolved locale is non-English, it awaits `applyLocale(initialLocale).catch(() => {})` before mounting (local Vite chunk in Tauri loads in <5 ms), preventing an English-to-Chinese flash at startup.

### 4. Namespace Partitioning & Lazy Loading

Partition catalogs into 12 cohesive JSON namespaces mirroring GitLane's domain structure:

| Namespace | Owns |
| --- | --- |
| `common` | Shared verbs/actions (`Cancel`, `Close`, `Save`, `Delete`, `Retry`, `Copy`), `components/ui/*`, accent labels, relative-time strings |
| `chrome` | Title bar, appearance menu, window controls, repo tabs & groups, action bar, overlays, software-update indicator & modal, root/panel error boundaries |
| `settings` | Global Settings shell, General/Language, Accounts, Identities, SSH Connections, Keyboard Shortcuts, About, and Repository Settings |
| `onboarding` | First-run screen, open/clone/init flows, remote SSH open flow, missing-repo screen |
| `navigation` | Branch navigator, sidebar sections, branch/tag/remote/worktree/stash context menus |
| `graph` | Commit graph headers/rows/tooltips, history search & filter, drag-drop action menu, commit context menu, branch/tag/worktree/stash/recovery dialogs |
| `changes` | Working changes, staging/include toggle, commit composer, file context menus, hunk/line staging, commit inspector, repo file editor |
| `review` | Diff workspace, stacked review, review notes, file history, blame |
| `conflicts` | Conflict resolution workspace, operation advisory & unavailable banners |
| `pulls` | Pull requests list, detail tabs (info/diff/checks/commits/threads/stack), create PR, forge help |
| `terminal` | Integrated terminal chrome, terminal agents settings, ACP AI agents & prompts settings, AI Actions modal, agent commit drafting |
| `errors` | `lib/gitError.ts` friendly messages, `store/ui/toasts.ts` recovery actions, store-emitted error/success copy |

**Bundling:**
- `en/*.json` imports statically in `en.ts` so `i18next` initializes synchronously with `en` as both default and fallback.
- `zh-CN/*.json` loads via `() => import("./locales/zh-CN/index.ts")` — Vite splits it into a separate chunk loaded only when `zh-CN` is active, keeping English eager JS growth limited to `i18next` + `react-i18next` + `en` JSON (~45–60 kB minified, well under bundle limits).
- Configure `vite.config.ts` `codeSplitting` only if needed so locale chunks stay separated from `vendor`.

### 5. Static Metadata & Formatting Patterns

- **Never evaluate `t()` at module load time:** Module-level arrays (`GeneralPanel.tsx` `THEME_OPTIONS`/`DENSITY_OPTIONS`, `SettingsModal.tsx` `NAV`, `AppearanceMenu.tsx` `OPTIONS`, `lib/accent.ts` `ACCENTS`, `lib/shortcuts.ts` `SHORTCUTS`) either store translation keys or resolve labels inside render via `useTranslation()`.
- **Dates, numbers & relative time:**
  - `src/lib/i18n/format.ts` caches `Intl.DateTimeFormat` and `Intl.NumberFormat` instances per `(locale, formatKey)` so hot virtualized commit-graph rows (`historyRowShared.ts`) and reflog rows (`reflogViewModel.ts`) avoid per-row formatter construction.
  - `src/lib/relativeTime.ts` keeps its exact unit boundaries (60s / 3600s / 86400s / 30d / 365d) and formats via `i18n.t("common:relativeTime.*", { count, lng })` (for crisp short forms like `2d ago` / `2天前` and long forms like `2 days ago` / `2 天前`, plus `just now` / `刚刚`), defaulting `lng` to `getActiveLocale()`.
  - Components rendering formatted dates/counts call `useTranslation()` (or `useResolvedLanguage()`) so switching language triggers a re-render.
- **Settings UI (`GeneralPanel.tsx`):** Add a `LANGUAGE` section using the existing `Select` primitive (`@/components/ui/Select`, complying with `no-raw-select.test.ts`), listing `System (Auto)` (localized) followed by each entry in `LOCALE_METADATA` displayed in its native autonym (`English`, `简体中文`) so a user who accidentally chose an unfamiliar language can always recognize their own.

### 6. Size-Ceiling & Refactoring Plan

Current touched files in the 201–400 line look band (`scripts/file-size-baseline.json` is empty):
- `src/store/ui.ts` (357 lines): +3–5 lines for type re-export and `sanitizeLanguagePreference` in `merge` — remains under 400.
- `src/lib/gitError.ts` (362 lines): replacing inline prose constants with `i18n.t("errors:...")` calls reduces line count. If any addition approaches 380 lines, split transport formatting into `src/lib/gitError/transport.ts`.
- `src/lib/shortcuts.ts` (329 lines): replacing inline `description` strings with key lookups keeps line count flat or smaller.
- Every new `.ts` file under `src/lib/i18n/` stays under 200 lines. JSON files are outside `check-file-sizes.mjs` and split across 12 namespaces.

### 7. Test Harness Isolation & Catalog Parity

- **Deterministic test locale:** Both `src/test/setup.node.ts` and `src/test/setup.ts` import `@/lib/i18n/instance` (which initializes synchronously to `"en"`) and reset `i18n.language` back to `"en"` in `afterEach` (`setup.ts`) so tests never leak a switched locale across cases and never depend on the host OS's `navigator.language`.
- **Automated parity gate (`src/lib/i18n/catalogParity.test.ts`):** Runs under the fast `node` Vitest project in `bun run test`, checking every non-English locale in `LOCALE_METADATA` against `en` for identical namespaces, identical key sets (no missing/extra keys), non-empty values, and identical `{{var}}` placeholder sets.

## Risks / Trade-offs

- **[Large extraction surface across ~344 `.tsx` files] →** Mitigate by executing extraction in ordered, domain-scoped phases (foundation → chrome/settings/onboarding → navigation/graph → changes/review/conflicts → pulls/terminal/errors) and running `bun check`, `bun run lint`, `bun run test`, and `bun run sizes` at the end of every phase so regressions surface immediately.
- **[UI layout truncation / wrapping with Chinese or longer strings] →** Mitigate by inspecting tight surfaces (title bar, action bar tabs, segmented controls, context menus, narrow sidebar buttons, status badges) in `bun run tauri dev` under `zh-CN` and preferring flexible widths (`min-w-0`, `truncate` with `title` tooltips) over rigid pixel widths where needed.
- **[Existing tests querying English copy failing if any component misses `en` catalog sync or reads OS locale] →** Mitigate by pinning tests to `"en"` in `setup.ts` / `setup.node.ts`, preserving exact English wording during extraction, and verifying the full Vitest suite after every phase.
- **[Stale module-level strings surviving a live language switch] →** Mitigate by banning `t()` at module scope and adding a live-switch integration test covering Settings, chrome, relative time, and subsequent error toasts.
- **[Git terminology inconsistencies in `zh-CN`] →** Mitigate by establishing a single terminology glossary in `docs/i18n.md` before translating catalogs so every namespace uses consistent Chinese terms (and keeps literal git/technical tokens like `HEAD`, `SSH`, `PR`, `LFS` uniform).
- **[Coverage ratchet (`bun run coverage`)] →** Mitigate by writing focused unit tests for every new module under `src/lib/i18n/` and `src/hooks/useResolvedLanguage.ts` so new files enter with high line coverage and never trip the coverage ratchet.
