# Proposal

## Why

GitHub issue #794: The 3-way merge view redesign (#761) established a cohesive visual language for changed files with context — syntax-highlighted lines with word-level marks, pane headers with role badges and line-count chips, side color rails, an amber dashed frame for the active block, in-flow block labels, and a single status bar. The everyday diff view still uses older chrome: violet hunk headers disconnected from the diff palette (`HunkCardHeader`), unhighlighted diff lines despite `Tokens` already accepting `lang`, no visible frame on the focused hunk during difference navigation (#752 / #753), unlabeled change blocks in `Full file` mode (#726), bare 28px `sideLabels` in split view, a missing `current / total` counter in `ReviewHeader`, and up to three stacked notice bars above the diff.

## What Changes

- **Frontend-only change** (`src/features/review/`, `src/features/history-inspect/`, `src/features/pull-requests/`, `src/lib/i18n/`). No Rust, IPC, or Tauri plugin changes.
- **Language-aware syntax highlighting on diff lines (§1):** Compute `languageForPath(file.path)` once per file in `UnifiedDiff`, `SplitDiff`, `VirtualUnifiedDiffBody`, `UnifiedDiffBody`, and `IncludeReview`, and thread `lang` through `UnifiedLine` and `SplitHalf` into `Tokens` (preserving overlaid word-level diff marks and `Tokens`'s `[content, dark, lang]` memoization). Multi-file callers (`StackedReview`, `PrDiffList`) pass the file's path-derived language automatically via the shared line primitives.
- **Neutral `HunkCardHeader` + `Full file` per-run labels (§2):**
  - Replace the violet `bg-violet-500/[0.06]` / `text-violet-600` styling on `HunkCardHeader` (`DiffBody.tsx`) with neutral surface framing (`bg-black/[0.03] dark:bg-white/[0.04]`), muted monospace `@@` text (`text-neutral-500`), a compact changed-line chip, and right-aligned `Stage` / `Unstage` pill.
  - In `Full file` mode (`hideHunkHeaders = true`), insert slim in-flow per-run label rows (`Change N of M · +a −d · lines X–Y` or `lines X–Y`) above each contiguous changed run so change blocks have clear visual boundaries while unchanged context remains dimmed.
- **Focused hunk / change-run framing (§3):** When difference navigation (`useHunkNavigation` / `IncludeReview` nav) lands on a hunk or full-file change run, visually frame the active block across its virtualized rows using the #761 active-block language (top/bottom 2px accent rule + amber dashed border matching `OutputHunk.tsx` + amber `Hunk N of M` / `Change N of M` badge in its label row). Clear the active focus frame when the user navigates elsewhere or manually scrolls away from the focused block.
- **Framed split pane headers (§4):** Upgrade `SplitDiff`'s `sideLabels` row to framed `rounded-lg border` pane headers modeled on `SplitConflict.tsx`: rose-tinted (`DIFF_DEL_BG`) old/left header with square `−` badge, bold title, muted monospace ref/oid subtitle, and right-aligned `−N lines` chip; emerald-tinted (`DIFF_ADD_BG`) new/right header with square `+` badge, bold title, subtitle, and `+N lines` chip. Derive and pass structured `sideLabels` from `ReviewWorkspace` (unstaged, staged, commit, range) as well as `IncludeReview`, while preserving the `44px` `GUTTER_WIDTH` center column when `gutter` is present.
- **`ReviewHeader` hunk counter with narrow-width degradation (§5):** Pass `differencePosition` (`{ current, total }`) from `ReviewWorkspace` into `ReviewHeader` and `DiffHunkNavButtons`. Keep the toolbar strictly single-line: display `current / total` inline in `Full` and `Compact` tiers, and hide/fold it cleanly in the `Overflow` tier (`REVIEW_HEADER_TIER.Overflow`) alongside secondary view controls.
- **Consolidated single status footer (§6):** Replace the stacked notice bars in `ReviewWorkspace` (`wholeFileTooLong`, `wholeFileStagingNotice`, `whitespaceIgnored`) with a single compact status footer bar below the diff carrying a status icon, concise combined notice text, and a contextual primary action (e.g., `Show whitespace` when whitespace-ignore disables hunk staging).

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `review/diff`: Extend diff rendering, header, and navigation requirements to cover language-aware syntax highlighting on diff lines, neutral hunk headers and `Full file` in-flow run labels, active focused-block framing with scroll-away clear, framed split pane headers preserving the Include gutter, `ReviewHeader` difference counter with responsive overflow degradation, and a consolidated single status bar replacing stacked notice bars.

## Non-goals

- No 3-pane layout, Result pane, bezier connectors, or `»` / `«` apply buttons in the diff view (staging keeps existing hunk/line and Include controls).
- No changes to `src/lib/diffTones.ts` color values or `--theirs` / `--theirs-soft` tokens (`--theirs` stays exclusive to merge conflicts).
- No separate redesign of multi-file review layouts (`StackedReview`, `PrDiffList`); they inherit syntax highlighting and neutral hunk headers through shared `DiffBody` primitives.
- No changes to initial landing-scroll behavior itself (owned by companion change `diff-land-on-first-change` / #793).

## Security, Auth & IPC Risk

None. This change is purely client-side React/CSS diff presentation and virtualized row rendering. It adds no Tauri commands, touches no credentials/secrets or provider tokens, and makes no backend or forge changes.

## Reference Patterns

- `src/features/conflicts/SplitConflict.tsx` (`Pane` header badges, titles, mono subtitles, chips)
- `src/features/conflicts/OutputHunk.tsx` (amber dashed active-block border & status header styling)
- `src/features/conflicts/ConflictEditor.tsx` (single bottom status footer pattern)
- `src/features/review/DiffBody.tsx` (`Tokens` memoized by `[content, dark, lang]`) & `src/lib/highlight/languages.ts` (`languageForPath`)
- `src/features/review/diff-hunk-nav/controls/DiffHunkNavButtons.tsx` (`position?: { current, total }`) & `src/features/history-inspect/DiffPane.tsx` (existing counter wiring)

## Impact

- `src/features/review/DiffBody.tsx` (`HunkCardHeader`, `UnifiedLine`, `UnifiedDiffBody`, `Tokens` wiring)
- `src/features/review/UnifiedDiff.tsx`, `src/features/review/SplitDiff.tsx`, `src/features/review/VirtualUnifiedDiffBody.tsx`
- `src/features/review/diffRows.ts` (full-file run-label rows + focus-block boundary metadata)
- `src/features/review/ReviewHeader.tsx`, `src/features/review/ReviewHeaderOverflowMenu.tsx`, `src/features/review/ReviewWorkspace.tsx`
- `src/features/review/include-diff/IncludeReview.tsx`
- `src/features/pull-requests/PrDiffList.tsx`, `src/features/review/StackedReviewList.tsx` (pass `lang` via file path)
- `src/lib/i18n/locales/{en,de,es,fr,ru,zh-CN}/review.json` (new labels for pane subtitles, run labels, focus badge, consolidated status bar)
- `openspec/specs/review/diff/spec.md` (via delta spec)
- Unit and UI tests under `src/features/review/` and `src/features/history-inspect/`
