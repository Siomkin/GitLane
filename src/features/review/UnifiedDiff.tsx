import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { FileDiff } from "@/lib/api";
import { useUi } from "@/store/ui";
import { ContextFoldRow } from "./ContextFoldRow";
import { HunkCardHeader, UnifiedLine } from "./DiffBody";
import { buildLineMeta, useLineComments } from "./comments";
import { spliceUnifiedContextRows } from "./contextExpand";
import { flattenUnified } from "./diffRows";
import { unifiedTones } from "./diffTones";
import { hunkBody, hunkStaging, type HunkActionApi } from "./hunkActions";
import { ChangeMinimap } from "./ChangeMinimap";
import { FullDiffNotice } from "./FullDiffNotice";
import { VirtualDiffList } from "./VirtualDiffList";
import { GUTTER_WIDTH, type DiffGutter } from "./SplitDiff";
import { useContextExpand, type ContextSource } from "./useContextExpand";
import { markKey, wordMarks } from "./wordMarks";

export function UnifiedDiff({
  file,
  hunkAction,
  surface,
  gutter,
  focus,
  hideHunkHeaders = false,
  dimContext = false,
  repoPath = null,
  contextSource,
}: {
  file: FileDiff;
  hunkAction: HunkActionApi | null;
  surface: string;
  gutter?: DiffGutter;
  focus?: { hunkIndex: number; lineIndex: number } | null;
  /** Drop the `@@` cards — a whole-file diff is one hunk with nothing to label. */
  hideHunkHeaders?: boolean;
  /** Subtly dim unchanged context lines in full-file mode. */
  dimContext?: boolean;
  /** Repository path for lazy stepped context expansion in `Changes` mode. */
  repoPath?: string | null;
  /** Which side to read hidden context lines from. */
  contextSource?: ContextSource;
}) {
  useTranslation("review");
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
    if (hideHunkHeaders) return all.filter((r) => r.kind !== "header");
    return spliceUnifiedContextRows(all, gaps, expansions, fileLines, loadingGapId, unavailable);
  }, [file.hunks, hideHunkHeaders, gaps, expansions, fileLines, loadingGapId, unavailable]);
  const focusIndex = focus
    ? rows.findIndex(
        (r) => r.kind === "line" && r.hunkIndex === focus.hunkIndex && r.lineIndex === focus.lineIndex,
      )
    : null;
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
          scrollToKey={focus ? `${focus.hunkIndex}:${focus.lineIndex}` : null}
          scrollElementRef={scrollRef}
          renderRow={(row) =>
            row.kind === "fold" ? (
              <ContextFoldRow
                gap={row.gap}
                expansion={row.expansion}
                loading={row.loading}
                unavailable={row.unavailable}
                onExpand={onExpand}
              />
            ) : row.kind === "expanded" ? (
              <UnifiedLine line={row.line} dimContext />
            ) : row.kind === "header" ? (
              <HunkCardHeader
                header={row.header}
                changed={row.changed}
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
            ) : gutter ? (
              <div className="flex">
                <div className="flex flex-none items-center justify-center" style={{ width: GUTTER_WIDTH }}>
                  {gutter(row.hunkIndex, [row.lineIndex])}
                </div>
                <div className="min-w-0 flex-1">
                  <UnifiedLine
                    line={row.line}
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
      {file.truncated && <FullDiffNotice />}
    </div>
  );
}
