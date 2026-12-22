# localization Specification Delta

## MODIFIED Requirements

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
