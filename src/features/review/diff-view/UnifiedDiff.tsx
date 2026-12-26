import { useMemo } from "react";
import type { FileDiff } from "@/lib/api";
import { languageForPath } from "@/lib/highlight";
import { useUi } from "@/store/ui";
import { UnifiedLine } from "./DiffBody";
import { DiffChromeRow, type HunkControls } from "./rows/DiffChromeRow";
import { buildLineMeta, useLineComments } from "@/features/review/comments";
import { unifiedTones } from "./model/diffTones";
import { hunkStaging, type HunkActionApi } from "@/features/review/hunkActions";
import { ChangeMinimap } from "./ChangeMinimap";
import type { HunkFocusTarget } from "@/features/review/diff-hunk-nav";
import { VirtualDiffList } from "./virtual-list/VirtualDiffList";
import { GUTTER_WIDTH, type DiffGutter } from "./SplitDiff";
import type { ContextSource } from "@/features/review/context-expand/useContextExpand";
import { UNIFIED_LAYOUT, useDiffRows } from "./useDiffRows";
import { markKey, wordMarks } from "./model/wordMarks";

export function UnifiedDiff({
  file,
  hunkAction,
  surface,
  gutter,
  hunkControls,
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
  hunkControls?: HunkControls;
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
  const lang = languageForPath(file.path);
  const { listProps, currentHeader, onExpand } = useDiffRows(UNIFIED_LAYOUT, {
    file,
    focus,
    hideHunkHeaders,
    repoPath,
    contextSource,
  });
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
          {...listProps}
          testId="review-unified-scroll"
          renderRow={(row, index) =>
            row.kind === "expanded" ? (
              <UnifiedLine line={row.line} lang={lang} dimContext />
            ) : row.kind !== "line" ? (
              <DiffChromeRow
                row={row}
                hunks={file.hunks}
                current={index === currentHeader}
                focusLabel={focusLabel}
                onExpand={onExpand}
                staging={hunkAction && { action: hunkAction, mode, disabledReason: unavailableReason }}
                hunkControls={hunkControls}
              />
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
