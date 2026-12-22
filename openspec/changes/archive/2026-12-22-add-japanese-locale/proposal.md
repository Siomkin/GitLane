# Proposal

- **Issue:** None
- **Process:** Frontend only (`src/lib/i18n/` + docs; no Rust, IPC, plugin, or capability changes)
- **Specs:** Delta to `openspec/specs/chrome/localization/spec.md`

## Why

GitLane ships in six languages, and Japanese developers currently fall back to English. The locale registry was built so a language can be added as a self-contained catalog change.

## What Changes

- Add a complete Japanese (`ja`, `日本語`) catalog across all 12 namespaces, loaded lazily like the other non-English locales.
- Register `ja` in the locale registry, so it appears in Settings → General and is picked automatically on a Japanese system.
- Add a Japanese terminology glossary and style notes to `docs/i18n.md`.
- Bring the localization spec's list of shipped languages up to date; it still names only English and Simplified Chinese.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chrome/localization`: Japanese joins the shipped locales, OS detection, and the Language selector.

## Non-goals

- Other new languages, and rewording existing catalogs.
- Native menus, raw git output, and the `Landing` site.

## Impact

- Follows the pattern of the `de`, `es`, `fr`, and `ru` catalogs. No new dependency, and the English startup bundle does not grow.
- **Secrets / Auth / IPC risk:** None.
