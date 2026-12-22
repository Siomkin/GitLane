# Design

## Context

`SUPPORTED_LOCALES`, `LOCALE_METADATA`, and `LOCALE_LOADERS` drive the selector, detection, and loading. No git engine, IPC command, or store is involved.

## Decisions

- **Locale code `ja`, no custom mapping.** The primary-subtag match in `resolveLocale()` already resolves `ja-JP` and `ja_JP`.
- **Selector order.** Autonyms are sorted with `localeCompare(…, "en")`, which places `日本語` between `Русский` and `简体中文`.
- **Plurals.** Japanese only uses `_other`. The `_one` keys repeat that text to keep key parity, as in `zh-CN`.
- **Working tree and worktree.** They are `作業ツリー` and `ワークツリー`, because `ワーキングツリー` is too easy to confuse with the latter.
- **Fonts.** The system font stack picks Japanese glyphs from `<html lang="ja">`, so no font is bundled.

## Risks / Trade-offs

- Some English sentences are split around a value with a fixed trailing period. The Japanese text is phrased to fit the existing markup instead of changing components for one locale.
