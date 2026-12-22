# Tasks

## 1. Catalog and registry

- [x] 1.1 Add the 12 `ja` namespace files and barrel under `src/lib/i18n/locales/ja/`.
- [x] 1.2 Register `ja` in `src/lib/i18n/locales.ts` and `src/lib/i18n/loaders.ts`.

## 2. Tests and docs

- [x] 2.1 Extend the locale registry, resolution, loading, date format, selector, and narrow-header tests with `ja`.
- [x] 2.2 Add the Japanese glossary and style notes to `docs/i18n.md`.

## 3. Verification

- [x] 3.1 Run `bun check`, `bun run lint`, `bun run sizes`, `bun run cycles`, `bun run test:coverage && bun run coverage`, and `bun run build`.
- [x] 3.2 Look at the interface in Japanese: language selector, history, changes and commit panel, settings, a destructive confirmation, and narrow buttons and tabs.
