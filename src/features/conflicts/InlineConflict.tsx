import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { VirtualLines } from "@/components/ui/VirtualLines";
import { cn } from "@/lib/cn";
import {
  effectiveDecision,
  resolvedRows,
  tokenize,
  type HunkChoice,
  type ConflictRegion,
  type Region,
  type RegionDecision,
  type WholeDecision,
} from "./conflictModel";
import { lineNoWidth, Tokens } from "./ConflictLine";

const ROW = "grid grid-cols-[max(46px,calc(var(--line-no)+8px))_1fr] font-mono text-[12.5px] leading-[21px]";
const LINE_H = 21;
const NUM = "select-none pr-2 text-right text-neutral-300 dark:text-neutral-600";

/** How many line numbers a region takes up; a conflict takes its longer side. */
const lineSpan = (region: Region) =>
  region.kind === "ctx" ? region.lines.length : Math.max(region.ours.length, region.theirs.length);

const SidePreview = ({
  title,
  sub,
  tone,
  lines,
  useLabel,
  onUse,
}: {
  title: string;
  sub: string;
  tone: "ours" | "theirs";
  lines: string[];
  useLabel: string;
  onUse: () => void;
}) => (
  <button type="button"
    onClick={onUse}
    className={cn(
      "group block w-full bg-white text-left transition-colors dark:bg-neutral-800",
      tone === "ours" ? "hover:bg-[var(--accent-soft)]" : "hover:bg-[var(--theirs-soft)]",
    )}
  >
    <div className="flex h-8 items-center gap-2 px-3">
      <span
        className={cn(
          "shrink-0 text-[11px] font-semibold",
          tone === "ours" ? "text-[color:var(--accent)]" : "text-[color:var(--theirs)]",
        )}
      >
        {title}
      </span>
      <span
        className={cn(
          "truncate font-mono text-[11px]",
          tone === "ours" ? "text-[color:var(--accent)]/70" : "text-[color:var(--theirs)]/70",
        )}
      >
        {sub}
      </span>
      <span
        className={cn(
          "ml-auto flex shrink-0 items-center gap-1 text-[11px] font-semibold opacity-0 transition-opacity group-hover:opacity-100",
          tone === "ours" ? "text-[color:var(--accent)]" : "text-[color:var(--theirs)]",
        )}
      >
        {useLabel}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-3 w-3">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </span>
    </div>
    <VirtualLines lines={lines} lineHeight={LINE_H}>
      {(i) => (
        <div className={cn(ROW, tone === "ours" ? "bg-[var(--accent-body)]" : "bg-[var(--theirs-soft)]")}>
          <span className={NUM} />
          <Tokens tokens={tokenize(lines[i] ?? "")} />
        </div>
      )}
    </VirtualLines>
  </button>
);

const ResolvedLines = ({ region, choice }: { region: ConflictRegion; choice: HunkChoice | undefined }) => {
  const rows = useMemo(() => resolvedRows(region, choice), [region, choice]);
  const lines = useMemo(() => rows.map((row) => row.line), [rows]);
  return (
    <VirtualLines lines={lines} lineHeight={LINE_H}>
      {(i) => (
        <div
          className={cn(
            ROW,
            rows[i]?.side === "ai"
              ? "bg-emerald-500/10"
              : rows[i]?.side === "a"
                ? "bg-[var(--accent-body)]"
                : "bg-[var(--theirs-soft)]",
          )}
        >
          <span className={NUM} />
          <Tokens tokens={tokenize(lines[i] ?? "")} />
        </div>
      )}
    </VirtualLines>
  );
};

export const InlineConflict = ({
  regions,
  oursSub,
  theirsSub,
  choiceFor,
  onDecide,
  onUndo,
}: {
  regions: Region[];
  oursSub: string;
  theirsSub: string;
  /** The one choice recorded for a hunk, if any (whole side / lines / custom). */
  choiceFor: (idx: number) => HunkChoice | undefined;
  onDecide: (idx: number, decision: WholeDecision) => void;
  onUndo: (idx: number) => void;
}) => {
  const { t } = useTranslation("conflicts");
  const scrollRef = useRef<HTMLDivElement>(null);
  const resolvedLabel = (dec: RegionDecision | undefined) => t(`inline.resolved.${dec ?? "lines"}`);

  // On open, land on the first still-undecided conflict instead of the file top.
  // The target is captured once per mounted file (the workspace remounts this
  // editor per file via key=path) — an external content refresh while the same
  // file stays mounted must NOT re-target (see InlineConflict.test.tsx).
  // jsdom has no layout engine and throws on scrollIntoView, so it's guarded.
  const [initialTarget] = useState(() =>
    regions.findIndex((r, i) => r.kind === "cf" && !choiceFor(i)),
  );
  useEffect(() => {
    if (initialTarget < 0) return;
    const raf = requestAnimationFrame(() => {
      const el = scrollRef.current?.querySelector<HTMLElement>(`[data-region="${initialTarget}"]`);
      if (!el || typeof el.scrollIntoView !== "function") return;
      try {
        el.scrollIntoView({ block: "center" });
      } catch {
        /* unimplemented under jsdom */
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [initialTarget]);

  let lineNo = 0;
  const lastNo = regions.reduce((n, region) => n + lineSpan(region), 0);
  return (
    <div ref={scrollRef} className="flex-1 overflow-auto py-1.5" style={lineNoWidth(lastNo)}>
      {/* One child, so each run of lines watches one element for shifts instead of every region. */}
      <div>
      {/* Regions retain positional identity for this file; decisions only change their rendering. */}
      {regions.map((region, idx) => {
        if (region.kind === "ctx") {
          const startNo = lineNo + 1;
          lineNo += lineSpan(region);
          return (
            <VirtualLines key={idx} lines={region.lines} lineHeight={LINE_H}>
              {(k) => (
                <div className={cn(ROW, "text-neutral-600 dark:text-neutral-300")}>
                  <span className={NUM}>{startNo + k}</span>
                  <Tokens tokens={tokenize(region.lines[k] ?? "")} />
                </div>
              )}
            </VirtualLines>
          );
        }
        const choice = choiceFor(idx);
        const dec = effectiveDecision(choice);
        lineNo += lineSpan(region);
        if (!dec) {
          return (
            <div
              key={idx}
              data-region={idx}
              className="mx-1.5 my-1 overflow-hidden rounded-md border border-amber-300/60 dark:border-amber-400/30"
            >
              <SidePreview
                title={t("inline.currentOurs")}
                sub={oursSub}
                tone="ours"
                lines={region.ours}
                useLabel={t("inline.useThis")}
                onUse={() => onDecide(idx, "ours")}
              />
              <SidePreview
                title={t("inline.incomingTheirs")}
                sub={theirsSub}
                tone="theirs"
                lines={region.theirs}
                useLabel={t("inline.useThis")}
                onUse={() => onDecide(idx, "theirs")}
              />
              <div className="flex border-t border-black/5 dark:border-white/5">
                <button type="button"
                  onClick={() => onDecide(idx, "both")}
                  className="h-7 w-full text-[11px] font-medium text-neutral-500 hover:bg-black/5 dark:text-neutral-300 dark:hover:bg-white/5"
                >
                  {t("inline.keepBoth")}
                </button>
              </div>
            </div>
          );
        }
        return (
          <div key={idx} data-region={idx} className="group relative">
            <ResolvedLines region={region} choice={choice} />
            <div className="absolute right-1.5 top-1 opacity-0 transition-opacity group-hover:opacity-100">
              <button type="button"
                onClick={() => onUndo(idx)}
                title={resolvedLabel(dec)}
                className="flex h-6 items-center gap-1 rounded-md border border-black/10 bg-white/90 px-2 text-[11px] font-medium text-neutral-600 shadow-sm backdrop-blur-sm hover:bg-white dark:border-white/10 dark:bg-neutral-900/80 dark:text-neutral-200 dark:hover:bg-neutral-900"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3">
                  <path d="M9 14 4 9l5-5" />
                  <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
                </svg>
                {t("inline.undo")}
              </button>
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
};
