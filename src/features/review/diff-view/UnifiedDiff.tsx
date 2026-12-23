import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { FileDiff } from "@/lib/api";
import { languageForPath } from "@/lib/highlight";
import { useUi } from "@/store/ui";
import { ContextFoldRow } from "@/features/review/context-expand/ContextFoldRow";
import { UnifiedLine } from "./DiffBody";
import { DiffRunHeader } from "./rows/DiffRunHeader";
import { HunkCardHeader } from "./rows/HunkCardHeader";
import { buildLineMeta, useLineComments } from "@/features/review/comments";
import { spliceUnifiedContextRows } from "@/features/review/context-expand/contextExpand";
import { currentHeaderIndex, flattenUnified, labelRuns } from "./model/diffRows";
import { unifiedTones } from "./model/diffTones";
import { hunkBody, hunkStaging, type HunkActionApi } from "@/features/review/hunkActions";
import { ChangeMinimap } from "./ChangeMinimap";
import { findUnifiedFocusRow, focusScrollKey, type HunkFocusTarget } from "@/features/review/diff-hunk-nav";
import { VirtualDiffList } from "./virtual-list/VirtualDiffList";
import { GUTTER_WIDTH, type DiffGutter } from "./SplitDiff";
import { useContextExpand, type ContextSource } from "@/features/review/context-expand/useContextExpand";
import { markKey, wordMarks } from "./model/wordMarks";

export function UnifiedDiff({
  file,
  hunkAction,
  surface,
  gutter,
  focus,
  focusLabel,
  hideHunkHeaders = false,
  dimContext = false,
  repoPath = null,
  contextSource,
}: {
  file: FileDiff;
  hunkAction: HunkActionApi | null;
  surface: string;
  gutter?: DiffGutter;
  focus?: HunkFocusTarget | null;
  /** Position text for the focused hunk's header, when the caller counts
   * something other than hunks. */
  focusLabel?: string;
  /** Drop the `@@` cards and label each changed run — a whole-file diff is one hunk. */
  hideHunkHeaders?: boolean;
  /** Subtly dim unchanged context lines in full-file mode. */
  dimContext?: boolean;
  /** Repository path for lazy stepped context expansion in `Changes` mode. */
  repoPath?: string | null;
  /** Which side to read hidden context lines from. */
  contextSource?: ContextSource;
}) {
  const { t } = useTranslation("review");
  const lang = languageForPath(file.path);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { gaps, expansions, fileLines, loadingGapId, unavailable, onExpand } = useContextExpand({
    file,
    enabled: !hideHunkHeaders,
    repoPath,
    source: contextSource,
    scrollRef,
    rowHeight: 22,
  });
  const rows = useMemo(() => {
    const all = flattenUnified(file.hunks);
    if (hideHunkHeaders) return labelRuns(all);
    return spliceUnifiedContextRows(all, gaps, expansions, fileLines, loadingGapId, unavailable);
  }, [file.hunks, hideHunkHeaders, gaps, expansions, fileLines, loadingGapId, unavailable]);
  const focusIndex = focus ? findUnifiedFocusRow(rows, focus) : null;
  const currentHeader = currentHeaderIndex(rows, focusIndex);
  const diffWhitespace = useUi((s) => s.diffWhitespace);
  const tones = useMemo(() => unifiedTones(file.hunks), [file.hunks]);
  const marks = useMemo(() => wordMarks(file.hunks, diffWhitespace), [file.hunks, diffWhitespace]);
  const lines = useMemo(() => buildLineMeta(file.hunks), [file.hunks]);
  const comments = useLineComments(surface, file.path, lines);
  const { unavailableReason, lineUnavailable, mode } = hunkStaging(file, hunkAction, diffWhitespace);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        <VirtualDiffList
          rows={rows}
          getKey={(row) => row.key}
          testId="review-unified-scroll"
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
                    ? (focusLabel ?? t("diff.hunkPosition", { current: row.hunkIndex + 1, total: file.hunks.length }))
                    : null
                }
                stage={
                  hunkAction
                    ? {
                        mode,
                        onClick: () =>
                          hunkAction.onApply(row.hunkIndex, row.header, hunkBody(file.hunks[row.hunkIndex])),
                        disabledReason: unavailableReason,
                      }
                    : null
                }
              />
            ) : row.kind === "run-header" ? (
              <DiffRunHeader run={row} current={index === currentHeader} />
            ) : gutter ? (
              <div className="flex">
                <div className="flex flex-none items-center justify-center" style={{ width: GUTTER_WIDTH }}>
                  {gutter(row.hunkIndex, [row.lineIndex])}
                </div>
                <div className="min-w-0 flex-1">
                  <UnifiedLine
                    line={row.line}
                    lang={lang}
                    comments={comments.rowFor(row.seq)}
                    controller={comments}
                    stage={null}
                    marks={marks.get(markKey(row.hunkIndex, row.lineIndex))}
                    dimContext={dimContext}
                  />
                </div>
              </div>
            ) : (
              <UnifiedLine
                line={row.line}
                lang={lang}
                marks={marks.get(markKey(row.hunkIndex, row.lineIndex))}
                comments={comments.rowFor(row.seq)}
                controller={comments}
                dimContext={dimContext}
                stage={
                  hunkAction && !lineUnavailable && row.line.kind !== "ctx"
                    ? { mode, onClick: () => hunkAction.onApplyLine(row.hunkIndex, row.lineIndex, row.line) }
                    : null
                }
              />
            )
          }
        />
        <ChangeMinimap tones={tones} />
      </div>
    </div>
  );
}
