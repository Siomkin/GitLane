// One side (A = ours, B = theirs) of the "Side by side" conflict editor: every
// line of that version, with per-line and per-block ticks on the conflicts.

import { useMemo, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon } from "@/components/ui/icons";
import { VirtualLines } from "@/components/ui/VirtualLines";
import { cn } from "@/lib/cn";
import type { PaneRow } from "./conflictModel";
import { lineNoWidth, Tokens } from "./ConflictLine";

export type Side = "a" | "b";

const Check = ({ w = "w-2.5 h-2.5" }: { w?: string }) => <CheckIcon strokeWidth="3" className={w} />;
const DashIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className="h-2.5 w-2.5">
    <path d="M5 12h14" />
  </svg>
);

export const LINE_H = 20;
// `h-5` keeps the block separator inside the fixed line height.
const ROW = "grid h-5 grid-cols-[26px_max(32px,calc(var(--line-no)+6px))_18px_1fr] font-mono text-[12px] leading-[20px]";
export const NUM = "select-none pr-1.5 text-right text-neutral-300 dark:text-neutral-600";
const tint = (side: Side) => (side === "a" ? "bg-[var(--accent-body)]" : "bg-[var(--theirs-body)]");

// Small square toggle (per-line and per-block), tinted by side + state.
const box = (side: Side, on: boolean, partial = false) =>
  cn(
    "grid h-[14px] w-[14px] shrink-0 cursor-pointer place-items-center rounded border transition",
    side === "a"
      ? on
        ? "border-[color:var(--accent)] bg-[var(--accent)] text-white"
        : partial
          ? "border-[color:var(--accent)] bg-[var(--accent-soft)] text-[color:var(--accent)]"
          : "border-[color:var(--accent)]/40 text-transparent hover:border-[color:var(--accent)]"
      : on
        ? "border-[color:var(--theirs)] bg-[var(--theirs)] text-[color:var(--bg)]"
        : partial
          ? "border-[color:var(--theirs)] bg-[var(--theirs-soft)] text-[color:var(--theirs)]"
          : "border-[color:var(--theirs)]/40 text-transparent hover:border-[color:var(--theirs)]",
  );

const PaneLine = ({
  side,
  ln,
  onToggleLine,
  onSetBlock,
}: {
  side: Side;
  ln: PaneRow;
  onToggleLine: (regionIdx: number, side: Side, lineIdx: number) => void;
  onSetBlock: (regionIdx: number, side: Side, on: boolean) => void;
}) => {
  const { t } = useTranslation("conflicts");
  return (
    <div
      data-region={ln.conflict ? ln.regionIdx : undefined}
      className={cn(
        ROW,
        ln.conflict ? tint(side) : "text-neutral-600 dark:text-neutral-300",
        ln.blockFirst && "border-t border-black/5 dark:border-white/5",
      )}
    >
      <span className="relative">
        {ln.blockFirst && (
          <button type="button"
            onClick={() => onSetBlock(ln.regionIdx, side, !ln.blockAll)}
            title={t("split.selectWholeBlock")}
            aria-label={t("split.selectWholeBlock")}
            className={cn(
              "absolute left-1.5 top-1/2 -translate-y-1/2",
              box(side, ln.blockAll, ln.blockSome),
            )}
          >
            {ln.blockAll ? <Check /> : ln.blockSome ? <DashIcon /> : null}
          </button>
        )}
      </span>
      <span className={NUM}>{ln.no}</span>
      <span className="grid place-items-center">
        {ln.conflict && (
          <button type="button"
            onClick={() => onToggleLine(ln.regionIdx, side, ln.lineIdx)}
            title={t("split.toggleLine")}
            aria-label={t("split.toggleLine")}
            className={box(side, ln.picked)}
          >
            {ln.picked ? <Check /> : null}
          </button>
        )}
      </span>
      <span className="whitespace-pre pl-1 pr-2">
        <Tokens tokens={ln.tokens} />
      </span>
    </div>
  );
};

export const Pane = ({
  side,
  title,
  sub,
  rows,
  all,
  scrollRef,
  onToggleLine,
  onSetBlock,
  onSelectAll,
}: {
  side: Side;
  title: string;
  sub: string;
  rows: PaneRow[];
  all: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  onToggleLine: (regionIdx: number, side: Side, lineIdx: number) => void;
  onSetBlock: (regionIdx: number, side: Side, on: boolean) => void;
  onSelectAll: (side: Side, on: boolean) => void;
}) => {
  const { t } = useTranslation("conflicts");
  const accent = side === "a";
  const lines = useMemo(() => rows.map((row) => row.tokens.map((token) => token.v).join("")), [rows]);
  // The conflict nav scrolls to a block's first line, so those stay mounted.
  const blockStarts = useMemo(() => rows.flatMap((row, i) => (row.blockFirst ? [i] : [])), [rows]);
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-black/5 dark:border-white/10">
      <div
        className={cn(
          "flex h-8 shrink-0 items-center gap-2 border-b border-black/5 px-2.5 dark:border-white/5",
          accent ? "bg-[var(--accent-soft)]" : "bg-[var(--theirs-soft)]",
        )}
      >
        <span
          className={cn(
            "grid h-4 w-4 shrink-0 place-items-center rounded text-[10px] font-bold",
            accent ? "bg-[var(--accent)] text-white" : "bg-[var(--theirs)] text-[color:var(--bg)]",
          )}
        >
          {accent ? "A" : "B"}
        </span>
        <span
          className={cn(
            "shrink-0 whitespace-nowrap text-[11px] font-semibold",
            accent ? "text-[color:var(--accent)]" : "text-[color:var(--theirs)]",
          )}
        >
          {title}
        </span>
        <span
          className={cn(
            "hidden truncate font-mono text-[10.5px] lg:inline",
            accent ? "text-[color:var(--accent)]/70" : "text-[color:var(--theirs)]/70",
          )}
        >
          {sub}
        </span>
        <button type="button"
          onClick={() => onSelectAll(side, !all)}
          className={cn(
            "ml-auto flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[10.5px] font-semibold",
            accent
              ? "text-[color:var(--accent)] hover:bg-[color:var(--accent)]/12"
              : "text-[color:var(--theirs)] hover:bg-[color:var(--theirs)]/12",
          )}
        >
          {all && <Check w="w-3 h-3" />}
          {all ? t("split.allAccepted") : t("split.acceptAll")}
        </button>
      </div>
      <div ref={scrollRef} className="flex-1 overflow-auto py-1" style={lineNoWidth(rows.length)}>
        <VirtualLines lines={lines} lineHeight={LINE_H} keep={blockStarts}>
          {(k) => rows[k] && <PaneLine side={side} ln={rows[k]} onToggleLine={onToggleLine} onSetBlock={onSetBlock} />}
        </VirtualLines>
      </div>
    </div>
  );
};
