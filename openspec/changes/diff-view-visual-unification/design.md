# Design

## Context

`UnifiedDiff`, `SplitDiff`, and `VirtualUnifiedDiffBody` render flat rows through `VirtualDiffList`; `UnifiedDiffBody`, `StackedReviewRow`, and `PrDiffList` reuse the same `HunkCardHeader` and `UnifiedLine`. #793 (first-change landing), #811 / #816 (scroll performance), and #761 (three-way conflicts) are merged, and this change builds on them as they are.

Frontend only: no Rust, IPC, store, or dependency changes. The footer calls the existing `useRepo` actions `setDiffWhitespace` and `setDiffWholeFile`, which also reload the open diff; the `useUi` setters of the same name only store the preference.

Mockups: Doop canvas "GitLane", page "#794 Diff View Visual Unification".

## Decisions

### 1. Syntax colors (`§1`)

- Add optional `lang?: Language` to `DiffLineText` and forward it to `CodeTokens` (`src/components/ui/CodeTokens.tsx`), which already memoizes on `[content, dark, lang]`. Update the `CodeTokens` comment that says diffs pass no `lang`.
- Thread `lang` through `UnifiedLine` and `SplitLine` → `SplitHalf`, including `"expanded"` context rows.
- Compute `languageForPath(path)` once per file in `UnifiedDiff`, `SplitDiff`, `VirtualUnifiedDiffBody`, and `UnifiedDiffBody`. `StackedReviewRow` and `PrDiffList` pass it per row from `row.file.path`; it is a plain lookup and `Language` is a primitive, so `UnifiedLine`'s memo holds.
- Only views that compute word marks today keep them. File history, Compare, stacked, and PR rows gain syntax colors, not word marks.

### 2. Neutral headers and run labels (`§2`)

- Move `HunkCardHeader` to `HunkCardHeader.tsx`. Replace violet with `bg-black/[0.03] dark:bg-white/[0.04]`, `border-b border-black/5 dark:border-white/5`, and `text-neutral-500 dark:text-neutral-400`. Keep `h-9`: `UnifiedDiffBody`, `stackedReviewRows.ts`, and `prDiffRows.ts` estimate 36px.
- The chip reads `+a −d`, omitting a zero side. Header rows in `diffRows.ts` therefore carry `add` and `del` instead of `changed`. This replaces the `N lines` / `N lines staged` text, so remove `diff.changedLines*` and `diff.changedLinesStaged*` from all locales; the `Unstage hunk` pill already says the hunk is staged.
- The `Stage` / `Unstage` pill is always visible instead of on hover. Disabled and `disabledReason` behavior is unchanged.
- Add a pure helper in `diffRows.ts` that, when `hideHunkHeaders` is true, replaces the dropped `@@` rows with a `run-header` row (`runIndex`, `totalRuns`, `add`, `del`) before each contiguous changed run. Runs must split exactly as `diffNavigationTargets` splits whole-file targets, so label ordinals match the counter. Extend `UnifiedDisplayRow` / `SplitDisplayRow` accordingly.
- `DiffRunHeader.tsx` renders `Change N of M · +a −d` in all three virtualized bodies.

### 3. Current-block label (`§3`)

- A pure helper takes the row index that `findUnifiedFocusRow` / `findSplitFocusRow` already return and walks back to the nearest `header` or `run-header` row. That row is current. This covers a hunk target, an Include difference inside a hunk, and a run, with no change to `diffFocus.ts`: the scroll target stays the changed line, and a run's label sits directly above its first line.
- Pass the current row index to the header through `renderRow`. `VirtualDiffList` skips mounted rows while scrolling (#816) and redraws them when the body re-renders with a new `renderRow`, so a new focus reaches mounted headers.
- Label text: `Hunk N of M` from `hunkIndex` and the hunk count; the run's own `Change N of M`; and in Include review's `Changes` mode, `Diff N of M` passed in by `IncludeReview` when the file has differences (a hunk can hold several). When `differences` is empty, Include navigation falls back to hunks (#793) and the label is `Hunk N of M`.
- Style is `font-semibold text-[color:var(--accent)]` on the label only. A run label that is not current uses neutral text.
- Because #793 lands on the first change, the first block is labeled when a diff opens.

### 4. Named split sides (`§4`)

- `SplitSideHeader.tsx` replaces `SplitDiff`'s inline `sideLabels` row. It stays a flat `h-7` row with a bottom border and no tint: a 16px `−` / `+` badge (`DIFF_DEL` / `DIFF_ADD`), the title, an optional mono subtitle, and a right-aligned muted `−N` / `+N`. The `GUTTER_WIDTH` spacer stays when `gutter` is present.
- `sideLabels` becomes `[SplitSide, SplitSide]` with `SplitSide = { title: string; subtitle?: string }`. Counts come from `file.add` / `file.del`. `IncludeReview` is the only current caller, so there is no string-tuple fallback.
- `reviewSideLabels.ts` derives both sides for `ReviewWorkspace`. It MUST check `selectedFile.source` first, as `contextSource` does: `commitDiffRouteFromRepo` always resolves with `source: commit`, so for a staged or unstaged file `route` describes the graph selection, not the diff on screen.
  - Unstaged: `Index` / `Working tree`.
  - Staged: `HEAD` + short `summary.headOid` (no subtitle on an unborn branch) / `Staged`.
  - Commit source, by `route.kind`: `Commit` → parent / commit short oids, `Range` → `route.base` / `route.head`, `Selection` → `Before selection` / `N commits`, `WorkingUnion` → base short oid / `Working tree`, `Working` → as unstaged.
  - `Commit` parent: read `parents[inspectParentIndex]` from the graph commit. `inspectParentRangeFromGraph` returns null for the first parent, so it is not enough alone. With no parent the title is `Empty tree`; when the commit is not in the loaded graph the title is `Parent` with no subtitle.

### 5. Header counter (`§5`)

- `ReviewHeader` takes `differencePosition` and passes it to `DiffHunkNavButtons` unless the tier is `Overflow`. `ReviewWorkspace` supplies `{ current: hunkNav.index, total: navTargets.length }`.
- Add `whitespace-nowrap` to the counter. The controls are measured with `ResizeObserver`, so the tier math picks up the extra width.
- Include review's `ReviewHeader` has no difference buttons (they are in `IncludeToolbar`) and gets no counter.

### 6. One status footer (`§6`)

- `ReviewStatusFooter.tsx` takes notices and one optional action. It renders nothing without notices; otherwise an amber icon, each notice in its own `<span>` separated by `·`, and the action on the right.
- The owner of each view builds the list: `ReviewWorkspace` (too long for `Full file`, staging needs `Changes`, whitespace ignored, truncated), `IncludeReview` (too long, `reason`, truncated), and `DiffPane` (too long, truncated). `UnifiedDiff` and `SplitDiff` stop rendering `FullDiffNotice`, which is deleted. `DiffTruncatedNotice` stays for stacked and PR rows.
- Exactly one action, first match wins:
  1. Truncated and the view can reload it: `Show full diff`. It has no other entry point.
  2. Whitespace ignored: `Show whitespace` (sets `DiffWhitespace.None`).
  3. Staging needs `Changes` mode: `Switch to Changes`.
- Include review never offers `Show full diff`: `loadFullFileDiff` reloads the store's `fileDiff`, not the differences Include shows. It states that the diff is truncated, once, and does not show "Load the full diff before staging hunks".
- `HandToAgentBar` stays below the footer.

### 7. File sizes

`ReviewWorkspace.tsx` is 396 lines against a ceiling of 400, so move the notices and side labels out before adding props. `SplitDiff.tsx` (339), `DiffBody.tsx` (329), and `IncludeReview.tsx` (310) have room once their pieces move.

## Risks / Trade-offs

- **The current block is quieter than a filled highlight.** The header counter and the scroll position back it up. If it proves too weak, a stronger cue can be added without changing the row model.
- **Staying label.** The label marks the navigation position, not the scroll position, the same as the counter.
- **Row heights:** `run-header` rows are close to the 22px estimate and are measured like other rows.
- **Existing tests:** `IncludeReview.test.tsx` expects the combined `HEAD · <oid>` label, and tests that expect `N lines` need the new chip. Notices keep their exact text.
- **i18n:** new keys go into all seven locales or `catalogParity.test.ts` fails.
