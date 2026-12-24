// The row list every windowed diff view renders: hunks flattened for the view's
// layout, hidden context spliced in (or runs labelled in whole-file mode), and
// the row difference navigation is on. The views only draw their line rows.

import { useMemo, useRef } from "react";
import type { DiffHunk, FileDiff } from "@/lib/api";
import {
  spliceSplitContextRows,
  spliceUnifiedContextRows,
  type ContextSplice,
  type SplitDisplayRow,
  type UnifiedDisplayRow,
} from "@/features/review/context-expand/contextExpand";
import { useContextExpand, type ContextSource } from "@/features/review/context-expand/useContextExpand";
import {
  findSplitFocusRow,
  findUnifiedFocusRow,
  focusScrollKey,
  type HunkFocusTarget,
} from "@/features/review/diff-hunk-nav";
import { currentHeaderIndex, flattenSplit, flattenUnified, labelRuns } from "./model/diffRows";

interface DiffLayout<Row> {
  rowHeight: number;
  wholeFile: (hunks: DiffHunk[]) => Row[];
  withContext: (hunks: DiffHunk[], ...context: ContextSplice) => Row[];
  focusRow: (rows: readonly Row[], focus: HunkFocusTarget) => number;
}

export const UNIFIED_LAYOUT: DiffLayout<UnifiedDisplayRow> = {
  rowHeight: 22,
  wholeFile: (hunks) => labelRuns(flattenUnified(hunks)),
  withContext: (hunks, ...context) => spliceUnifiedContextRows(flattenUnified(hunks), ...context),
  focusRow: findUnifiedFocusRow,
};

export const SPLIT_LAYOUT: DiffLayout<SplitDisplayRow> = {
  rowHeight: 19,
  wholeFile: (hunks) => labelRuns(flattenSplit(hunks)),
  withContext: (hunks, ...context) => spliceSplitContextRows(flattenSplit(hunks), ...context),
  focusRow: findSplitFocusRow,
};

const rowKey = (row: { key: string }) => row.key;

export function useDiffRows<Row extends { kind: string; key: string }>(
  layout: DiffLayout<Row>,
  {
    file,
    focus,
    hideHunkHeaders,
    repoPath,
    contextSource,
  }: {
    file: FileDiff;
    focus?: HunkFocusTarget | null;
    /** Drop the `@@` cards and label each changed run — a whole-file diff is one hunk. */
    hideHunkHeaders: boolean;
    repoPath: string | null;
    contextSource?: ContextSource;
  },
) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { gaps, expansions, fileLines, loadingGapId, unavailable, onExpand } = useContextExpand({
    file,
    enabled: !hideHunkHeaders,
    repoPath,
    source: contextSource,
    scrollRef,
    rowHeight: layout.rowHeight,
  });
  const rows = useMemo(
    () =>
      hideHunkHeaders
        ? layout.wholeFile(file.hunks)
        : layout.withContext(file.hunks, gaps, expansions, fileLines, loadingGapId, unavailable),
    [layout, file.hunks, hideHunkHeaders, gaps, expansions, fileLines, loadingGapId, unavailable],
  );
  const focusIndex = focus ? layout.focusRow(rows, focus) : null;
  return {
    /** Spread onto `VirtualDiffList`. */
    listProps: {
      rows,
      getKey: rowKey,
      scrollToIndex: focusIndex,
      scrollToKey: focusScrollKey(focus),
      scrollElementRef: scrollRef,
    },
    /** Index of the header or run label that owns the focused row. */
    currentHeader: currentHeaderIndex(rows, focusIndex),
    onExpand,
  };
}
