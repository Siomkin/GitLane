// Shared highlighted diff rendering used by the single-file review and the
// stacked changes review. The unified view matches the design prototype: each
// hunk is a rounded card, changed lines stage from a hover button in the sign
// column, and a right-rail handle pins "local comments" (single line or a
// dragged range) that are later handed to an agent. The split view keeps its
// simpler two-pane layout.

import { memo, useCallback, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { DiffHunk, DiffLine } from "@/lib/api";
import type { CharRange } from "@/lib/wordDiff";
import { cn } from "@/lib/cn";
import { highlight, Language } from "@/lib/highlight";
import { MONO_FONT } from "@/lib/ui";
import { useResolvedTheme } from "@/hooks/useResolvedTheme";
import { useVirtualRows } from "@/hooks/useVirtualRows";
import { useUi } from "@/store/ui";
import { CheckIcon, MinusIcon, PlusIcon } from "@/components/ui/icons";
import { flattenUnified } from "./diffRows";
import { markKey, wordMarks } from "./wordMarks";
import {
  buildLineMeta,
  CommentCard,
  CommentEditor,
  CommentHandle,
  useLineComments,
  type LineCommentsController,
  type LineRowComments,
} from "./comments";
import { DIFF_ADD, DIFF_ADD_BG, DIFF_ADD_WORD, DIFF_DEL, DIFF_DEL_BG, DIFF_DEL_WORD } from "@/lib/diffTones";

export const MONO = MONO_FONT;

// Add/del tints + rails, shared by unified and split (`lib/diffTones`).
const ADD_BG = DIFF_ADD_BG;
const DEL_BG = DIFF_DEL_BG;
const ADD_RAIL = DIFF_ADD;
const DEL_RAIL = DIFF_DEL;

export const numCell =
  "w-[42px] flex-none px-2 text-right text-neutral-400 dark:text-neutral-500 tabular-nums select-none";

/** Background for the changed-word marks on a line of this kind. */
export const wordMarkColor = (kind: DiffLine["kind"]) => (kind === "add" ? DIFF_ADD_WORD : DIFF_DEL_WORD);

export function Tokens({
  content,
  lang = Language.Generic,
  marks,
  markColor,
  wrap = false,
}: {
  content: string;
  lang?: Language;
  /** Changed-word ranges to tint over the syntax colours (word-level diff). */
  marks?: CharRange[];
  markColor?: string;
  /** Soft-wrap long lines inside fixed-width diff rows (keep false for fixed-height editors). */
  wrap?: boolean;
}) {
  const dark = useResolvedTheme() === "dark";
  const textClass = wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre";
  // Highlighting runs a global regex per call; memoize so a parent re-render
  // (or a sibling line's state change) doesn't re-tokenize this line. Diffs pass
  // no `lang` and keep the generic tokenizer (unchanged); the file viewer passes
  // the file's detected language to colour by type.
  const tokens = useMemo(() => highlight(content, dark, lang), [content, dark, lang]);
  if (tokens.length === 0) return <span className={textClass}> </span>;
  if (!marks?.length) {
    return (
      <span className={textClass}>
        {tokens.map((tok, i) => (
          <span key={i} style={{ color: tok.color }}>
            {tok.text}
          </span>
        ))}
      </span>
    );
  }
  // Split each syntax token at the mark boundaries so a word can carry both its
  // syntax colour and the changed-word background.
  const pieces: { text: string; color?: string; marked: boolean }[] = [];
  let offset = 0;
  for (const tok of tokens) {
    let start = 0;
    while (start < tok.text.length) {
      const at = offset + start;
      const inside = marks.find(([s, e]) => at >= s && at < e);
      const next = inside
        ? inside[1]
        : Math.min(offset + tok.text.length, ...marks.map(([s]) => s).filter((s) => s > at));
      const end = Math.min(next - offset, tok.text.length);
      pieces.push({ text: tok.text.slice(start, end), color: tok.color, marked: !!inside });
      start = end;
    }
    offset += tok.text.length;
  }
  return (
    <span className={textClass}>
      {pieces.map((piece, i) => (
        <span
          key={i}
          style={{ color: piece.color, background: piece.marked ? markColor : undefined }}
          className={piece.marked ? "rounded-[2px]" : undefined}
        >
          {piece.text}
        </span>
      ))}
    </span>
  );
}

/** Footer shown under a diff the backend capped at the line limit, with an
 * explicit escape hatch to re-fetch the whole thing. */
export function DiffTruncatedNotice({
  onShowFull,
  loading,
  message,
}: {
  onShowFull?: () => void;
  loading?: boolean;
  message?: string;
}) {
  const { t } = useTranslation("review");
  return (
    <div className="flex items-center gap-3 border-t border-amber-300/50 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-700 dark:border-amber-400/20 dark:bg-amber-400/[0.06] dark:text-amber-300">
      <span>{message ?? t("diff.truncatedDefault")}</span>
      {onShowFull && (
        <button
          type="button"
          onClick={onShowFull}
          disabled={loading}
          className="ml-auto flex-none rounded-md border border-amber-400/50 px-2.5 py-1 font-medium hover:bg-amber-100/70 disabled:cursor-wait disabled:opacity-50 dark:hover:bg-amber-400/10"
        >
          {loading ? t("diff.loading") : t("diff.showFullDiff")}
        </button>
      )}
    </div>
  );
}

// ===========================================================================
// Unified + split views — flat hunk header, line staging, in-diff comments.
// ===========================================================================

/** A hunk's stage/unstage affordance. `mode` flips label + icon; `disabledReason`
 * (e.g. truncated/untracked) shows a disabled pill with an explanatory title. */
export type HunkStage = { mode: "stage" | "unstage"; onClick: () => void; disabledReason?: string | null };

/** A single changed line's stage/unstage affordance (the sign-column button). */
export type LineStage = { mode: "stage" | "unstage"; onClick: () => void };

/** Flat full-width hunk header bar: the @@ header, the changed-line count, and
 * (when staging is available) a Stage/Unstage hunk pill. */
export const HunkCardHeader = ({
  header,
  changed,
  stage,
}: {
  header: string;
  changed: number;
  stage?: HunkStage | null;
}) => {
  const { t } = useTranslation("review");
  const disabled = !!stage?.disabledReason;
  return (
    <div className="group/hunk flex h-9 items-center gap-2 border-b border-violet-500/10 bg-violet-500/[0.06] px-3 dark:border-white/5 dark:bg-violet-400/[0.08]">
      <span
        className="min-w-0 flex-1 truncate font-mono text-[12px] text-violet-600 dark:text-violet-300"
        style={{ fontFamily: MONO }}
      >
        {header}
      </span>
      {stage && (
        <button
          type="button"
          disabled={disabled}
          title={stage.disabledReason ?? undefined}
          onClick={(e) => {
            e.stopPropagation();
            stage.onClick();
          }}
          className={cn(
            "flex h-7 flex-none items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-semibold opacity-0 transition group-hover/hunk:opacity-100 focus:opacity-100",
            disabled
              ? "cursor-not-allowed border border-black/10 text-neutral-400 dark:border-white/10"
              : stage.mode === "unstage"
                ? "border border-[color:var(--accent)]/40 bg-[color:var(--accent)]/10 text-[color:var(--accent)]"
                : "border border-black/10 text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
          )}
        >
          {!disabled && stage.mode === "unstage" && <CheckIcon width={10} height={10} />}
          {disabled
            ? t("diff.unavailable")
            : stage.mode === "unstage"
              ? t("diff.unstageHunk")
              : t("diff.stageHunk")}
        </button>
      )}
      <span className="flex-none text-[11px] text-neutral-500 dark:text-neutral-400">
        {stage?.mode === "unstage"
          ? t("diff.changedLinesStaged", { count: changed })
          : t("diff.changedLines", { count: changed })}
      </span>
    </div>
  );
};

/** The small hover icon button to stage/unstage one line. Overlaid on the sign
 * column in the unified view, and placed at the end of a changed half in the
 * split view — pass a `className` to position it. */
export const LineStageButton = ({ stage, className }: { stage: LineStage; className?: string }) => {
  const { t } = useTranslation("review");
  const label = stage.mode === "unstage" ? t("diff.unstageLine") : t("diff.stageLine");
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        stage.onClick();
      }}
      className={cn(
        "grid h-4 w-4 flex-none place-items-center rounded-[4px] border border-black/25 bg-white text-[color:var(--accent)] opacity-0 transition hover:bg-[color:var(--accent)]/10 focus:opacity-100 group-hover/line:opacity-100 dark:border-white/30 dark:bg-neutral-800",
        className,
      )}
    >
      {stage.mode === "unstage" ? (
        <MinusIcon width={10} height={10} strokeWidth={3} />
      ) : (
        <PlusIcon width={10} height={10} strokeWidth={3} />
      )}
    </button>
  );
};

// Memoized: `line` is a stable object from the cached FileDiff; the small option
// objects (stage/comments) change only when this row's state does, so unrelated
// re-renders of the diff body skip unchanged rows.
export const UnifiedLine = memo(function UnifiedLine({
  line,
  stage,
  comments,
  controller,
  marks,
  dimContext = false,
}: {
  line: DiffLine;
  stage?: LineStage | null;
  comments?: LineRowComments | null;
  controller?: LineCommentsController | null;
  /** Changed-word ranges for a paired removed/added line. */
  marks?: CharRange[];
  /** Subtly dim unchanged context lines in full-file mode so edits stand out. */
  dimContext?: boolean;
}) {
  const tone = line.kind;
  const selecting = !!comments?.selecting;
  const covered = !!comments?.covered;
  const sign = tone === "add" ? "+" : tone === "del" ? "−" : "";
  const signColor = tone === "add" ? ADD_RAIL : tone === "del" ? DEL_RAIL : undefined;
  const bg = selecting
    ? "var(--accent-soft)"
    : tone === "add"
      ? ADD_BG
      : tone === "del"
        ? DEL_BG
        : covered
          ? "rgba(120,120,120,0.06)"
          : "transparent";
  const rail = tone === "add" ? ADD_RAIL : tone === "del" ? DEL_RAIL : covered ? "rgba(120,120,120,0.5)" : "transparent";

  const grid = (
    <div
      className={cn(
        "grid grid-cols-[92px_minmax(0,1fr)_36px] items-start",
        tone === "ctx" && !covered && !selecting && "hover:bg-black/[0.02] dark:hover:bg-white/[0.03]",
      )}
      style={{
        fontFamily: MONO,
        fontSize: "12.5px",
        lineHeight: "22px",
        minHeight: "22px",
        background: bg,
        borderLeft: `3px solid ${rail}`,
      }}
      onMouseEnter={comments?.onRowEnter}
    >
      <div className="grid grid-cols-[1fr_1fr_22px] items-center">
        <span className="select-none pr-1 text-right tabular-nums text-neutral-400 dark:text-neutral-500">
          {line.oldNo ?? ""}
        </span>
        <span className="select-none pr-1 text-right tabular-nums text-neutral-400 dark:text-neutral-500">
          {line.newNo ?? ""}
        </span>
        <span className="relative grid select-none place-items-center">
          <span
            className={cn(stage && "transition-opacity group-hover/line:opacity-0")}
            style={signColor ? { color: signColor } : undefined}
          >
            {sign}
          </span>
          {stage && <LineStageButton stage={stage} className="absolute inset-0 m-auto" />}
        </span>
      </div>
      <span className={cn("min-w-0 pl-2", dimContext && tone === "ctx" && "opacity-60")}>
        <Tokens content={line.content} marks={marks} markColor={wordMarkColor(tone)} wrap />
      </span>
      <span className="flex items-center justify-end pr-3">{comments ? <CommentHandle row={comments} /> : null}</span>
    </div>
  );

  const body = (
    <>
      {grid}
      {comments?.editHere && controller ? <CommentEditor scope={comments.scope} controller={controller} /> : null}
      {comments?.showCard ? (
        <CommentCard scope={comments.scope} body={comments.body} onEdit={comments.edit} onDelete={comments.remove} />
      ) : null}
    </>
  );

  return <div className="group/line">{body}</div>;
});

/** Full unified diff body for a file (all hunks), rendered as hunk cards. It
 * grows inside the surrounding page's scroller and mounts only the rows near the
 * viewport. When `file` and `surface` are given, each line gains the
 * local-comment affordances (the comment controller is scoped to this file +
 * review surface). */
export function UnifiedDiffBody({
  hunks,
  file,
  surface,
}: {
  hunks: DiffHunk[];
  file?: string;
  surface?: string;
}) {
  const diffWhitespace = useUi((s) => s.diffWhitespace);
  const lines = useMemo(() => (file ? buildLineMeta(hunks) : []), [hunks, file]);
  const marks = useMemo(() => wordMarks(hunks, diffWhitespace), [hunks, diffWhitespace]);
  const controller = useLineComments(surface ?? "", file ?? "", lines);
  const rows = useMemo(() => flattenUnified(hunks), [hunks]);
  const listRef = useRef<HTMLDivElement>(null);
  // Stable callbacks: the virtualizer rebuilds every row's measurement whenever
  // these change.
  const estimateSize = useCallback((index: number) => (rows[index]?.kind === "header" ? 36 : 22), [rows]);
  const getItemKey = useCallback((index: number) => rows[index]?.key ?? String(index), [rows]);
  const virtualizer = useVirtualRows(listRef, rows.length, estimateSize, getItemKey);
  return (
    <div ref={listRef} className="relative" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((item) => {
        const row = rows[item.index];
        if (!row) return null;
        return (
          <div
            key={item.key}
            data-index={item.index}
            ref={virtualizer.measureElement}
            className="absolute inset-x-0 top-0"
            style={{ transform: `translateY(${item.start - virtualizer.options.scrollMargin}px)` }}
          >
            {row.kind === "header" ? (
              <HunkCardHeader header={row.header} changed={row.changed} />
            ) : (
              <UnifiedLine
                line={row.line}
                marks={marks.get(markKey(row.hunkIndex, row.lineIndex))}
                comments={file ? controller.rowFor(row.seq) : null}
                controller={file ? controller : null}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
