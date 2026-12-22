# localization Specification

## Purpose

Defines GitLane's multilanguage (i18n) support across the desktop frontend: automatic operating-system language detection, explicit language selection and persistence in Settings, immediate live switching without restart, English fallback guarantees, locale-aware date/number/relative-time formatting, and isolation from git CLI parsing and user-authored content.

## Requirements

### Requirement: Default language follows the operating system locale

When no explicit language preference is stored, GitLane SHALL default to System (Auto) and resolve the active language from the OS preferred-language list in priority order, falling back to English (`en`). Regional tags of a shipped language (such as `ja-JP` or `fr-CA`) SHALL resolve to that language. Simplified Chinese tags (`zh-CN`, `zh-SG`, `zh-Hans*`, bare `zh`) SHALL resolve to `zh-CN`; Traditional Chinese tags (`zh-TW`, `zh-HK`, `zh-MO`, `zh-Hant*`) SHALL NOT map to `zh-CN` while unshipped.

#### Scenario: Operating system prefers Simplified Chinese
- **GIVEN** no explicit language preference is stored
- **WHEN** GitLane starts on a system whose preferred languages are `["zh-Hans-CN", "en-US"]`
- **THEN** the active interface language resolves to `zh-CN` and the UI renders in Simplified Chinese

#### Scenario: Operating system prefers Japanese
- **GIVEN** no explicit language preference is stored
- **WHEN** GitLane starts on a system whose preferred languages are `["ja-JP", "en-US"]`
- **THEN** the active interface language resolves to `ja` and the UI renders in Japanese

#### Scenario: Operating system prefers an unsupported locale with a supported secondary locale
- **GIVEN** no explicit language preference is stored
- **WHEN** GitLane starts on a system whose preferred languages are `["ko-KR", "zh-CN", "en-US"]`
- **THEN** the active interface language resolves to `zh-CN`

#### Scenario: Operating system prefers Traditional Chinese while only Simplified Chinese is shipped
- **GIVEN** no explicit language preference is stored
- **WHEN** GitLane starts on a system whose preferred languages are `["zh-Hant-TW", "en-US"]`
- **THEN** the active interface language falls back to `en` rather than rendering Simplified Chinese

#### Scenario: Operating system prefers only unsupported locales
- **GIVEN** no explicit language preference is stored
- **WHEN** GitLane starts on a system whose preferred languages are `["ko-KR", "pt-BR"]`
- **THEN** the active interface language falls back to `en`

### Requirement: Users can select and persist the interface language in Settings

Settings → General SHALL provide a Language selector listing **System (Auto)** and each supported language labeled in its own native autonym (`Deutsch`, `English`, `Español`, `Français`, `Русский`, `日本語`, `简体中文`). Choosing a language SHALL persist across app restarts and across repository switches or closes. A corrupt or unrecognized stored language value SHALL degrade safely to System (Auto) without failing launch.

#### Scenario: Selecting Simplified Chinese persists across restarts
- **GIVEN** Settings → General is open with Language set to System (Auto)
- **WHEN** the user selects `简体中文` and restarts GitLane
- **THEN** GitLane launches with Language set to `简体中文` and renders in Simplified Chinese

#### Scenario: Selecting Japanese
- **GIVEN** Settings → General is open
- **WHEN** the user selects `日本語`
- **THEN** the interface switches to Japanese, the document `lang` attribute becomes `ja`, and the choice persists across restarts

#### Scenario: Switching or closing repositories keeps the chosen language
- **GIVEN** the user has selected `简体中文`
- **WHEN** the user switches to another repository tab or closes all repositories
- **THEN** the interface language remains `简体中文`

#### Scenario: Corrupt stored language value degrades safely
- **GIVEN** persisted UI preferences contain an unrecognized language value such as `"xx-INVALID"` or a non-string
- **WHEN** GitLane starts
- **THEN** GitLane launches cleanly and treats the preference as System (Auto), falling back to `en` if the OS locale is unsupported

### Requirement: Switching language updates the interface immediately without restart

Changing the language preference SHALL update all visible UI chrome, open Settings panels, active workspace views, menus, tooltips, and accessibility labels immediately without restarting or reloading the window. Newly triggered toasts, confirmation dialogs, and friendly git error messages SHALL use the newly active language, and the document's `lang` attribute SHALL reflect the resolved BCP 47 locale tag.

#### Scenario: Live switch inside Settings
- **GIVEN** Settings → General is open in English
- **WHEN** the user switches Language to `简体中文`
- **THEN** the Settings sidebar, General panel headings and labels, and background workspace chrome update to Simplified Chinese immediately without closing Settings or reloading the window
- **AND** the document `lang` attribute becomes `zh-CN`

#### Scenario: Subsequent notifications use the updated language
- **GIVEN** the user switched Language from English to `简体中文` during the current session
- **WHEN** a subsequent git operation succeeds or fails with a classified friendly error
- **THEN** the toast and any recovery action labels display in Simplified Chinese

### Requirement: Missing translations fall back to English

If an active non-English locale is missing a translation entry or fails to load its catalog, GitLane SHALL display the canonical English (`en`) string rather than an empty string or raw internal translation key.

#### Scenario: Missing key in active locale
- **GIVEN** the active interface language is `zh-CN` and a specific key has no `zh-CN` translation
- **WHEN** a view renders that key
- **THEN** the view displays the English (`en`) text instead of a blank label or raw key path

#### Scenario: Non-English catalog fails to load
- **GIVEN** the user selects a non-English locale whose catalog chunk fails to load
- **WHEN** the switch fails
- **THEN** the application remains usable in English without crashing

### Requirement: Dates, relative times, and counts follow the active language

Relative timestamps (such as commit and pull-request ages), formatted dates (in commit history, commit inspection, reflog, and release notes), and formatted numeric counts SHALL format according to the resolved interface language rather than hardcoded English strings or an uncoordinated system default.

#### Scenario: Relative commit ages localize on switch
- **GIVEN** the commit graph displays a commit created 2 days ago
- **WHEN** the active language is `en`
- **THEN** the relative age renders in English
- **WHEN** the user switches the language to `zh-CN`
- **THEN** the relative age re-renders using Simplified Chinese relative-time formatting

#### Scenario: Formatted dates and counts follow the resolved locale
- **GIVEN** the user views commit details or file line counts with Language set to `zh-CN`
- **WHEN** timestamps and line counts render
- **THEN** they format using the `zh-CN` locale

### Requirement: Git operations, raw CLI output, and user content stay unaffected by UI language

Changing the interface language SHALL NOT alter git subprocess localization or deterministic git output parsing, SHALL NOT translate raw git hook or CLI stderr output, and SHALL NOT alter repository data such as branch names, tag names, file paths, commit messages, pull request titles/bodies, or user-authored AI prompts.

#### Scenario: Git write operation under Simplified Chinese
- **GIVEN** the interface language is set to `zh-CN`
- **WHEN** the user merges, rebases, pulls, or pushes a branch whose git hook prints raw output
- **THEN** git output classification behaves identically to English, friendly wrapper copy renders in Simplified Chinese, and the hook's own output remains verbatim

#### Scenario: User and repository content remain untranslated
- **GIVEN** the interface language is set to `zh-CN`
- **WHEN** the user views the commit graph, diff, and pull requests
- **THEN** branch names, file paths, commit messages, and PR bodies appear verbatim

### Requirement: Shipped locales cover the full frontend with structural parity

GitLane SHALL ship English (`en`), German (`de`), Spanish (`es`), French (`fr`), Russian (`ru`), Japanese (`ja`), and Simplified Chinese (`zh-CN`), each covering every user-facing frontend surface (window chrome, settings, onboarding, branch navigator, commit graph, working changes and commit composer, diff and stacked review, conflict resolution, pull requests, worktrees, stashes, recovery, file editor, terminal chrome, AI actions, and friendly errors). Every shipped non-English locale MUST match the English catalog's keys and interpolation placeholders.

#### Scenario: Complete Simplified Chinese catalog parity
- **GIVEN** the shipped `en` and `zh-CN` translation catalogs
- **WHEN** catalog validation runs
- **THEN** every key and interpolation placeholder present in `en` is present in `zh-CN`, with no missing keys or mismatched placeholder names

#### Scenario: Complete parity for every shipped locale
- **GIVEN** the shipped `en` catalog and each other shipped catalog, including `ja`
- **WHEN** catalog validation runs
- **THEN** every key and interpolation placeholder present in `en` is present in that catalog, with no missing keys or mismatched placeholder names
