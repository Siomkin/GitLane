# Proposal

## Why

GitHub issue #794: The 3-way merge view redesign (#761) established a cohesive visual language for changed files with context — syntax-highlighted lines with word-level marks, pane headers with role badges and line-count chips, side color rails, clear active-block cues, in-flow block labels, and a single status bar. The everyday diff view still uses older chrome: violet hunk headers disconnected from the diff palette (`HunkCardHeader`), unhighlighted diff lines despite `Tokens` already accepting `lang`, no visible active cue on the navigated hunk during difference navigation (#752 / #753), unlabeled change blocks in `Full file` mode (#726), bare 28px `sideLabels` in split view, a missing `current / total` counter in `ReviewHeader`, and up to three stacked notice bars above the diff.

## What Changes

- **Frontend-only change** (`src/features/review/`, `src/features/history-inspect/`, `src/features/pull-requests/`, `src/lib/i18n/`). No Rust, IPC, or Tauri plugin changes.
- **Language-aware syntax highlighting on diff lines (§1):** Add optional `lang?: Language` to `DiffLineText` (`src/features/review/DiffLineText.tsx`, forwarding to `Tokens` while preserving overlaid word-level diff marks and `Tokens`'s `[content, dark, lang]` memoization), thread `lang` through `UnifiedLine` and `SplitLine` → `SplitHalf`, and compute `languageForPath(path)` once per file in `UnifiedDiff`, `SplitDiff`, `VirtualUnifiedDiffBody` (covering `"expanded"` context rows too), and `UnifiedDiffBody` (also covering multi-file `ReviewFileSection`). `IncludeReview` inherits highlighting via `UnifiedDiff` / `SplitDiff`; multi-file `StackedReviewRow` and `PrDiffList` pass each row's file-path language directly.
- **Neutral `HunkCardHeader` + `Full file` per-run labels (§2):**
  - Replace the violet `bg-violet-500/[0.06]` / `text-violet-600` styling on `HunkCardHeader` (`DiffBody.tsx`) with neutral surface framing (`bg-black/[0.03] dark:bg-white/[0.04]`), muted monospace `@@` text (`text-neutral-500`), a compact changed-line chip, and an always-visible right-aligned `Stage` / `Unstage` pill.
  - In `Full file` mode (`hideHunkHeaders = true`), insert slim in-flow per-run label rows (`Change N of M · +a −d · lines X–Y` or `lines X–Y`) above each contiguous changed run across `UnifiedDiff`, `SplitDiff`, and `VirtualUnifiedDiffBody` so change blocks have clear visual boundaries while unchanged context remains dimmed.
- **Active navigated hunk / change-run header cue (§3):** When difference navigation (`useHunkNavigation` / `IncludeReview` nav) lands on a hunk, Include difference, or full-file change run, highlight the active block's header row flush across its full width (`var(--accent-soft)` tint + `2px` top `var(--accent)` rule + plain `font-semibold text-[color:var(--accent)]` `Hunk N of M` / `Change N of M` / `Diff N of M` label — no inset box or borders around code lines so line numbers, rails, and code indentation stay 100% vertically aligned). Clear the active highlight when the user navigates elsewhere or manually scrolls the focused block completely out of the viewport.
- **Framed split pane headers (§4):** Upgrade `SplitDiff`'s `sideLabels` row to framed `rounded-lg border` pane headers modeled on `SplitPane.tsx`: rose-tinted (`DIFF_DEL_BG`) old/left header with square `−` badge, bold title, muted monospace ref/oid subtitle, and right-aligned `−N lines` chip; emerald-tinted (`DIFF_ADD_BG`) new/right header with square `+` badge, bold title, subtitle, and `+N lines` chip. Derive and pass structured `sideLabels` from `ReviewWorkspace` (all `CommitDiffRoute` arms: unstaged, staged, commit with active `inspectParentIndex`, range, multi-commit selection, and working union) as well as `IncludeReview`, while preserving the `44px` `GUTTER_WIDTH` center column when `gutter` is present.
- **`ReviewHeader` hunk counter with narrow-width degradation (§5):** Pass `differencePosition` (`{ current, total }`) from `ReviewWorkspace` into `ReviewHeader` and `DiffHunkNavButtons` (keeping the counter `whitespace-nowrap shrink-0`). Keep the toolbar strictly single-line: display `current / total` inline in `Full` and `Compact` tiers, and hide it in the `Overflow` tier (`REVIEW_HEADER_TIER.Overflow`) while secondary view controls move to the `…` menu.
- **Consolidated single status footer (§6):** Replace the stacked top notice bars in `ReviewWorkspace` (`wholeFileTooLong`, `wholeFileStagingNotice`, `whitespaceIgnored`), `IncludeReview` (`tooLong`, `reason`), and `DiffPane` (`wholeFileTooLong`), coordinated with bottom truncation notices (`FullDiffNotice` / `DiffTruncatedNotice`), with a single compact status footer bar below the diff carrying a status icon, concise combined notice text, and a contextual primary action (e.g., `Show whitespace` when whitespace-ignore disables hunk/difference staging, or `Show full diff` when truncated).

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `review/diff`: Extend diff rendering, header, and navigation requirements to cover language-aware syntax highlighting on diff lines, neutral hunk headers and `Full file` in-flow run labels, flush active-header highlighting on navigated blocks with scroll-away clear, framed split pane headers preserving the Include gutter, `ReviewHeader` difference counter with responsive overflow degradation, and a consolidated single status bar replacing stacked notice bars.

## Non-goals

- No 3-pane layout, Result pane, bezier connectors, or `»` / `«` apply buttons in the diff view (staging keeps existing hunk/line and Include controls).
- No changes to `src/lib/diffTones.ts` color values or `--theirs` / `--theirs-soft` tokens (`--theirs` stays exclusive to merge conflicts).
- No separate redesign of multi-file review layouts (`StackedReview`, `PrDiffList`); they inherit syntax highlighting and neutral hunk headers through shared `DiffBody` primitives.
- No changes to initial landing-scroll behavior itself (owned by companion change `diff-land-on-first-change` / #793).

## Security, Auth & IPC Risk

None. This change is purely client-side React/CSS diff presentation and virtualized row rendering. It adds no Tauri commands, touches no credentials/secrets or provider tokens, and makes no backend or forge changes.

## Reference Patterns

- `src/features/conflicts/SplitPane.tsx` (`Pane` header badges, titles, mono subtitles)
- `src/features/conflicts/OutputHunk.tsx` (always-visible hunk action pills & status bar language)
- `src/features/conflicts/ConflictEditor.tsx` (single bottom status footer pattern)
- `src/features/review/DiffLineText.tsx` (`DiffLineText` + `Tokens` memoized by `[content, dark, lang]`) & `src/lib/highlight/languages.ts` (`languageForPath`)
- `src/features/review/diff-hunk-nav/controls/DiffHunkNavButtons.tsx` (`position?: { current, total }`) & `src/features/history-inspect/DiffPane.tsx` (existing counter wiring)

## Impact

- `src/features/review/DiffLineText.tsx` (`DiffLineText` forwarding `lang` to `Tokens`)
- `src/features/review/DiffBody.tsx` (`UnifiedLine`, `UnifiedDiffBody`, extracted `HunkCardHeader.tsx` + `DiffRunHeader`)
- `src/features/review/UnifiedDiff.tsx`, `src/features/review/SplitDiff.tsx` (extracted `SplitPaneHeader.tsx`), `src/features/review/VirtualUnifiedDiffBody.tsx`, `src/features/review/VirtualDiffList.tsx`
- `src/features/review/diffRows.ts`, `src/features/review/contextExpand.ts`, `src/features/review/diff-hunk-nav/focus/diffFocus.ts` (full-file `run-header` rows, run-header focus targeting, focus-block range & boundary metadata)
- `src/features/review/ReviewHeader.tsx`, `src/features/review/diff-hunk-nav/controls/DiffHunkNavButtons.tsx`, `src/features/review/ReviewWorkspace.tsx` (extracted `ReviewStatusFooter.tsx` + `reviewSideLabels.ts`)
- `src/features/review/include-diff/IncludeReview.tsx`, `src/features/history-inspect/DiffPane.tsx`
- `src/features/pull-requests/PrDiffList.tsx`, `src/features/review/StackedReviewRow.tsx` (pass `lang` via file path)
- `src/lib/i18n/locales/{en,de,es,fr,ja,ru,zh-CN}/review.json` (new labels for pane subtitles, run labels, focus badge, consolidated status bar)
- `openspec/specs/review/diff/spec.md` (via delta spec)
- Unit and UI tests under `src/features/review/` and `src/features/history-inspect/`
