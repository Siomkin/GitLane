// The split (side-by-side) diff view: SplitDiff renders the virtualized rows,
// SplitLine one left/right pair, SplitHalf one pane. The three change together
// (one axis: split-layout rendering), so they share this file (GL-162).

import { useMemo, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { DiffLine, FileDiff } from "@/lib/api";
import { cn } from "@/lib/cn";
import { languageForPath, type Language } from "@/lib/highlight";
import { useUi } from "@/store/ui";
import { ContextFoldRow } from "@/features/review/context-expand/ContextFoldRow";
import { LineStageButton, MONO, numCell, wordMarkColor } from "./DiffBody";
import { DiffLineText } from "./rows/DiffLineText";
import { DiffRunHeader } from "./rows/DiffRunHeader";
import { HunkCardHeader } from "./rows/HunkCardHeader";
import type { SplitSide } from "./model/reviewSideLabels";
import { SplitSideHeader } from "./rows/SplitSideHeader";
import { markKey, wordMarks, type WordMarks } from "./model/wordMarks";
import type { CharRange } from "@/lib/wordDiff";
import {
  buildLineMeta,
  CommentCard,
  CommentEditor,
  CommentHandle,
  useLineComments,
  type LineCommentsController,
  type LineRowComments,
} from "@/features/review/comments";
import { spliceSplitContextRows } from "@/features/review/context-expand/contextExpand";
import { currentHeaderIndex, flattenSplit, labelRuns, type SplitRow } from "./model/diffRows";
import { splitTones } from "./model/diffTones";
import { hunkBody, hunkStaging, type HunkActionApi } from "@/features/review/hunkActions";
import { ChangeMinimap } from "./ChangeMinimap";
import { findSplitFocusRow, focusScrollKey, type HunkFocusTarget } from "@/features/review/diff-hunk-nav";
import { useContextExpand, type ContextSource } from "@/features/review/context-expand/useContextExpand";
import { VirtualDiffList } from "./virtual-list/VirtualDiffList";
import { DIFF_ADD, DIFF_ADD_BG, DIFF_DEL, DIFF_DEL_BG } from "@/lib/diffTones";

/** Optional controls drawn in a narrow column between the two sides (split) or
 * before the line (unified) — the Include view's per-difference checkbox and
 * revert. Gets the row's hunk and the hunk line indices the row shows. */
export type DiffGutter = (hunkIndex: number, lineIndexes: number[]) => ReactNode;

/** Width of the {@link DiffGutter} column. */
export const GUTTER_WIDTH = 44;

export function SplitDiff({
  file,
  hunkAction,
  surface,
  gutter,
  focus,
  focusLabel,
  hideHunkHeaders = false,
  dimContext = false,
  sideLabels,
  repoPath = null,
  contextSource,
}: {
  file: FileDiff;
  hunkAction: HunkActionApi | null;
  surface: string;
  gutter?: DiffGutter;
  /** Scroll the row showing this hunk line into view. */
  focus?: HunkFocusTarget | null;
  /** Position text for the focused hunk's header, when the caller counts
   * something other than hunks. */
  focusLabel?: string;
  /** Drop the `@@` cards and label each changed run — a whole-file diff is one hunk. */
  hideHunkHeaders?: boolean;
  /** Subtly dim unchanged context lines in full-file mode. */
  dimContext?: boolean;
  /** Column headings for the old and new sides (e.g. HEAD / Working tree). */
  sideLabels?: [SplitSide, SplitSide];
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
    rowHeight: 19,
  });
  const rows = useMemo(() => {
    const all = flattenSplit(file.hunks);
    if (hideHunkHeaders) return labelRuns(all);
    return spliceSplitContextRows(all, gaps, expansions, fileLines, loadingGapId, unavailable);
  }, [file.hunks, hideHunkHeaders, gaps, expansions, fileLines, loadingGapId, unavailable]);
  const focusIndex = focus ? findSplitFocusRow(rows, focus) : null;
  const currentHeader = currentHeaderIndex(rows, focusIndex);
  const diffWhitespace = useUi((s) => s.diffWhitespace);
  const tones = useMemo(() => splitTones(file.hunks), [file.hunks]);
  const marks = useMemo(() => wordMarks(file.hunks, diffWhitespace), [file.hunks, diffWhitespace]);
  // One controller over the file's lines (same seq space as unified, so a
  // mixed-side range like L12–R12 still resolves). Each half resolves its own
  // line's seq; `confineDragToSide` keeps a drag within the column it started on.
  const lines = useMemo(() => buildLineMeta(file.hunks), [file.hunks]);
  const comments = useLineComments(surface, file.path, lines, { confineDragToSide: true });
  const { unavailableReason, lineUnavailable, mode } = hunkStaging(file, hunkAction, diffWhitespace);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {sideLabels && (
        <SplitSideHeader
          sides={sideLabels}
          add={file.add}
          del={file.del}
          gutterWidth={gutter ? GUTTER_WIDTH : undefined}
        />
      )}
      <div className="relative min-h-0 flex-1">
        <VirtualDiffList
          rows={rows}
          getKey={(row) => row.key}
          testId="review-split-scroll"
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
              <SplitLine
                row={row.row}
                hunkIndex={-1}
                controller={comments}
                left={null}
                right={null}
                lineStage={null}
                gutter={gutter ? () => null : undefined}
                marks={marks}
                lang={lang}
                dimContext
              />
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
            ) : (
              <SplitLine
                row={row.row}
                hunkIndex={row.hunkIndex}
                controller={comments}
                left={row.leftSeq != null ? comments.rowFor(row.leftSeq) : null}
                right={row.rightSeq != null ? comments.rowFor(row.rightSeq) : null}
                lineStage={
                  hunkAction && !lineUnavailable ? { mode, onApply: hunkAction.onApplyLine } : null
                }
                gutter={gutter}
                marks={marks}
                lang={lang}
                dimContext={dimContext}
              />
            )
          }
        />
        <ChangeMinimap tones={tones} />
      </div>
    </div>
  );
}

function SplitLine({
  row,
  hunkIndex,
  lineStage,
  controller,
  left,
  right,
  gutter,
  marks,
  lang,
  dimContext = false,
}: {
  row: SplitRow;
  hunkIndex: number;
  gutter?: DiffGutter;
  marks: WordMarks;
  lang: Language;
  dimContext?: boolean;
  lineStage: {
    mode: "stage" | "unstage";
    onApply: (hunkIndex: number, lineIndex: number, line: DiffLine) => void;
  } | null;
  controller: LineCommentsController;
  left?: LineRowComments | null;
  right?: LineRowComments | null;
}) {
  const { left: leftCell, right: rightCell } = row;
  return (
    <div>
      <div className="flex" style={{ fontFamily: MONO, fontSize: "12.5px", lineHeight: "19px", minHeight: "19px" }}>
        <SplitHalf
          no={leftCell?.line.oldNo ?? null}
          content={leftCell ? leftCell.line.content : null}
          tone={leftCell?.line.kind === "del" ? "del" : "ctx"}
          marks={leftCell ? marks.get(markKey(hunkIndex, leftCell.lineIndex)) : undefined}
          lang={lang}
          comments={left}
          dimContext={dimContext}
          action={
            leftCell && leftCell.line.kind === "del" && lineStage ? (
              <LineStageButton
                stage={{
                  mode: lineStage.mode,
                  onClick: () => lineStage.onApply(hunkIndex, leftCell.lineIndex, leftCell.line),
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2"
              />
            ) : null
          }
          border
        />
        {gutter && (
          <div
            className="flex flex-none items-center justify-center border-r border-black/5 dark:border-white/5"
            style={{ width: GUTTER_WIDTH }}
          >
            {gutter(
              hunkIndex,
              [leftCell?.lineIndex, rightCell?.lineIndex].filter((i): i is number => i != null),
            )}
          </div>
        )}
        <SplitHalf
          no={rightCell?.line.newNo ?? null}
          content={rightCell ? rightCell.line.content : null}
          tone={rightCell?.line.kind === "add" ? "add" : "ctx"}
          marks={rightCell ? marks.get(markKey(hunkIndex, rightCell.lineIndex)) : undefined}
          lang={lang}
          comments={right}
          dimContext={dimContext}
          action={
            rightCell && rightCell.line.kind === "add" && lineStage ? (
              <LineStageButton
                stage={{
                  mode: lineStage.mode,
                  onClick: () => lineStage.onApply(hunkIndex, rightCell.lineIndex, rightCell.line),
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2"
              />
            ) : null
          }
        />
      </div>
      {/* Each side's editor/card renders below the row, indented under that half;
       * the scope label ("Comment on line L4 / R20") names the side. */}
      {left?.editHere ? (
        <CommentEditor scope={left.scope} controller={controller} indent="ml-[46px] mr-3" />
      ) : null}
      {left?.showCard ? (
        <CommentCard scope={left.scope} body={left.body} onEdit={left.edit} onDelete={left.remove} indent="ml-[46px] mr-3" />
      ) : null}
      {right?.editHere ? (
        <CommentEditor scope={right.scope} controller={controller} indent="ml-[50%] mr-3" />
      ) : null}
      {right?.showCard ? (
        <CommentCard scope={right.scope} body={right.body} onEdit={right.edit} onDelete={right.remove} indent="ml-[50%] mr-3" />
      ) : null}
    </div>
  );
}

const HATCH =
  "repeating-linear-gradient(45deg, transparent 0 5px, rgba(128,128,128,0.11) 5px 6px)";

// One pane of a split row, and its own hover group (`group/line`) so hovering it
// reveals only this side's stage button + comment handle.
function SplitHalf({
  no,
  content,
  tone,
  marks,
  lang,
  action,
  comments,
  border,
  dimContext = false,
}: {
  no: number | null;
  content: string | null;
  tone: "ctx" | "add" | "del";
  marks?: CharRange[];
  lang: Language;
  action?: ReactNode;
  comments?: LineRowComments | null;
  border?: boolean;
  dimContext?: boolean;
}) {
  const present = content != null;
  const baseBg = tone === "add" ? DIFF_ADD_BG : tone === "del" ? DIFF_DEL_BG : "transparent";
  // Comment selection/coverage tints this side independently of the other.
  const bg = comments?.selecting
    ? "var(--accent-soft)"
    : comments?.covered
      ? "rgba(120,120,120,0.06)"
      : baseBg;
  const gut = tone === "add" ? DIFF_ADD : tone === "del" ? DIFF_DEL : "transparent";
  return (
    <div
      className={cn(
        "group/line flex min-w-0 flex-1 items-start overflow-hidden",
        border && "border-r border-black/5 dark:border-white/5",
      )}
      style={{
        background: bg,
        // Missing line on this side: diagonal hatch instead of a flat block so
        // it reads clearly as "no counterpart here".
        backgroundImage: present ? undefined : HATCH,
        borderLeft: `3px solid ${gut}`,
      }}
      onMouseEnter={comments?.onRowEnter}
    >
      {/* Stage button overlays the line number (mirrors the unified view's
       * sign-column staging); the number fades under it on hover. */}
      <span className={cn(numCell, "relative")}>
        <span className={cn(!!action && "transition-opacity group-hover/line:opacity-0")}>{no ?? ""}</span>
        {action}
      </span>
      {present ? (
        <span className={cn("min-w-0 flex-1 pr-2", dimContext && tone === "ctx" && "opacity-60")}>
          <DiffLineText content={content} lang={lang} marks={marks} markColor={wordMarkColor(tone)} />
        </span>
      ) : (
        <span className="flex-1" />
      )}
      {comments ? (
        <span className="flex flex-none items-center self-stretch pl-1 pr-2.5">
          <CommentHandle row={comments} />
        </span>
      ) : null}
    </div>
  );
}
