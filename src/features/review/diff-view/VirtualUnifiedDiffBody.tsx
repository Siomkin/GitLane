// `UnifiedDiffBody` for panes that own their scrolling (GL-234): the same hunk-card rows,
// routed through `VirtualDiffList` so a huge file mounts only its visible rows
// instead of every line at once. "Show full diff" on a 50k-line lockfile used to
// build that whole tree as raw DOM.
//
// Deliberately narrower than `UnifiedDiff`: no hunk staging and no line comments,
// because the read-only panes that use this (file history, compare) offer
// neither. `UnifiedDiffBody` is for surfaces that render inline inside a
// page-level scroller and so cannot own a scroll container.
//
// Requires a positioned, bounded parent — `VirtualDiffList` fills it with
// `absolute inset-0` and owns the scrolling itself.

import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { DiffHunk, FileDiff } from "@/lib/api";
import { languageForPath } from "@/lib/highlight";
import { ContextFoldRow } from "@/features/review/context-expand/ContextFoldRow";
import { UnifiedLine } from "./DiffBody";
import { DiffRunHeader } from "./rows/DiffRunHeader";
import { HunkCardHeader } from "./rows/HunkCardHeader";
import { spliceUnifiedContextRows } from "@/features/review/context-expand/contextExpand";
import { currentHeaderIndex, flattenUnified, labelRuns } from "./model/diffRows";
import { findUnifiedFocusRow, focusScrollKey, type HunkFocusTarget } from "@/features/review/diff-hunk-nav";
import { useContextExpand, type ContextSource } from "@/features/review/context-expand/useContextExpand";
import { VirtualDiffList } from "./virtual-list/VirtualDiffList";

const EMPTY_FILE: FileDiff = {
  path: "",
  status: "M",
  add: 0,
  del: 0,
  binary: true,
  hunks: [],
  truncated: false,
};

export function VirtualUnifiedDiffBody({
  hunks,
  file,
  repoPath = null,
  contextSource,
  testId,
  focus,
  hideHunkHeaders = false,
  dimContext = false,
}: {
  hunks: DiffHunk[];
  file?: FileDiff;
  repoPath?: string | null;
  contextSource?: ContextSource;
  testId?: string;
  focus?: HunkFocusTarget | null;
  hideHunkHeaders?: boolean;
  dimContext?: boolean;
}) {
  const { t } = useTranslation("review");
  const lang = languageForPath(file?.path ?? "");
  const scrollRef = useRef<HTMLDivElement>(null);
  const { gaps, expansions, fileLines, loadingGapId, unavailable, onExpand } = useContextExpand({
    file: file ?? EMPTY_FILE,
    enabled: !hideHunkHeaders && !!file,
    repoPath,
    source: contextSource,
    scrollRef,
    rowHeight: 22,
  });
  const rows = useMemo(() => {
    const all = flattenUnified(hunks);
    if (hideHunkHeaders) return labelRuns(all);
    return spliceUnifiedContextRows(all, gaps, expansions, fileLines, loadingGapId, unavailable);
  }, [hunks, hideHunkHeaders, gaps, expansions, fileLines, loadingGapId, unavailable]);
  const focusIndex = focus ? findUnifiedFocusRow(rows, focus) : null;
  const currentHeader = currentHeaderIndex(rows, focusIndex);
  return (
    <VirtualDiffList
      rows={rows}
      getKey={(row) => row.key}
      testId={testId}
      scrollToIndex={focusIndex}
      scrollToKey={focusScrollKey(focus)}
      scrollElementRef={scrollRef}
      renderRow={(row, index) =>
        row.kind === "fold" ? (
          <ContextFoldRow
            gap={row.gap}
            expansion={row.expansion}
            loading={row.loading}
            unavailable={row.unavailable}
            onExpand={onExpand}
          />
        ) : row.kind === "expanded" ? (
          <UnifiedLine line={row.line} lang={lang} dimContext />
        ) : row.kind === "header" ? (
          <HunkCardHeader
            header={row.header}
            add={row.add}
            del={row.del}
            position={
              index === currentHeader
                ? t("diff.hunkPosition", { current: row.hunkIndex + 1, total: hunks.length })
                : null
            }
          />
        ) : row.kind === "run-header" ? (
          <DiffRunHeader run={row} current={index === currentHeader} />
        ) : (
          <UnifiedLine line={row.line} lang={lang} dimContext={dimContext} />
        )
      }
    />
  );
}
