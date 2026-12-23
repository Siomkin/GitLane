# Proposal

## Why

GitHub issue #794: the three-way conflict view (#761) shows changed files with syntax colors, named sides, a clear current block, and one status bar. The everyday diff view still has older chrome: violet hunk headers (violet means "merged" or "bot" elsewhere in the app), diff lines without language colors, no sign of which hunk difference navigation (#753) or first-change landing (#793) is on, unlabeled change blocks in `Full file` mode (#726), unnamed split sides outside Include review, no `current / total` counter in `ReviewHeader`, and up to three notice bars stacked above the diff.

This change closes those gaps in the diff view's own flat style. It does not copy the conflict view's framed panes: there, cards separate two versions the user chooses between, while a diff is one document.

## What Changes

- **Frontend only** (`src/features/review/`, `src/features/history-inspect/`, `src/features/pull-requests/`, `src/lib/i18n/`). No Rust, IPC, or Tauri plugin changes.
- **Syntax colors on diff lines (§1):** pass the file's language to the shared `CodeTokens` renderer, which already supports it. Word-level marks stay on top where a view shows them.
- **Neutral hunk headers and `Full file` run labels (§2):** replace the violet header with a neutral strip, a `+a −d` chip, and an always-visible `Stage` / `Unstage` pill. In `Full file` mode, put a thin `Change N of M · +a −d` row above each changed run.
- **Current-block label (§3):** the header of the block that navigation is on shows `Hunk N of M` (`Diff N of M` in Include review, `Change N of M` in `Full file`) in accent text. The strip stays neutral, and the label stays until the user moves to another block.
- **Named split sides (§4):** the existing flat split heading row gets a `−` / `+` badge, a side name, an optional mono ref, and a line count, in every single-file split diff.
- **`ReviewHeader` counter (§5):** show `current / total` beside the previous/next buttons in the `Full` and `Compact` tiers; hide it in `Overflow`.
- **One status footer (§6):** replace the notice bars above the diff, and the truncation bar below it, with a single footer that has at most one action.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `review/diff`: syntax colors on diff lines, neutral hunk headers and `Full file` run labels, current-block label, named split sides, header difference counter, and a single status footer.

## Non-goals

- No accent wash, accent rule, or frame on the current block. The default accent is the same green as added lines, so a tinted header reads as added code. Without a highlight there is also nothing to clear on scroll, so `VirtualDiffList` does not change.
- No framed or tinted split pane cards, and no line range in run labels (the line numbers sit beside it).
- No 3-pane layout, Result pane, connectors, or `»` / `«` apply buttons beyond Include review's existing controls.
- No changes to `src/lib/diffTones.ts` values or to `--theirs`, which stays exclusive to conflicts.
- No separate redesign of `StackedReview` or `PrDiffList`; they get syntax colors and neutral headers through shared components and keep their own truncation notices.
- No change to landing or scroll behavior (#793), and no restyle of the inline split editor.

## Security, Auth & IPC Risk

None. This is client-side presentation: no Tauri commands, credentials, or forge changes.

## Reference Patterns

- `src/components/ui/CodeTokens.tsx` (`lang`, `marks`) and `languageForPath` from `@/lib/highlight`, as used by `three-way/ThreeWayConflict.tsx`
- `src/features/conflicts/ConflictEditorFooter.tsx` (icon + message + action footer)
- `src/features/review/diff-hunk-nav/controls/DiffHunkNavButtons.tsx` (`position`), already wired in `DiffPane` and `PrDiffList`

## Impact

- `src/features/review/`: `DiffLineText.tsx`, `DiffBody.tsx`, `UnifiedDiff.tsx`, `SplitDiff.tsx`, `VirtualUnifiedDiffBody.tsx`, `StackedReviewRow.tsx`, `diffRows.ts`, `contextExpand.ts` (row types), `ReviewHeader.tsx`, `ReviewWorkspace.tsx`, `include-diff/IncludeReview.tsx`, `include-diff/includeDiffModel.ts`, `diff-hunk-nav/controls/DiffHunkNavButtons.tsx`
- New: `HunkCardHeader.tsx`, `DiffRunHeader.tsx`, `SplitSideHeader.tsx`, `ReviewStatusFooter.tsx`, `reviewSideLabels.ts`; removed: `FullDiffNotice.tsx`
- `src/features/history-inspect/DiffPane.tsx`, `src/features/pull-requests/diff-tab/PrDiffList.tsx`
- `src/lib/i18n/locales/{en,de,es,fr,ja,ru,zh-CN}/review.json`
- Unit and UI tests beside the code above
