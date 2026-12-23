import { useTranslation } from "react-i18next";
import type { StashContextCommit } from "@/lib/api";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useUi } from "@/store/ui";
import { HighlightMatch } from "@/components/ui/HighlightMatch";
import { StashIcon } from "@/components/ui/icons";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  computeColumnLayout,
  type GraphColumnLayout,
} from "@/features/graph/columns";
import { formatDate, formatFullDate } from "./model/historyRowShared";

export function StashGraphMarker({ tone, left }: { tone: "active" | "muted"; left: number }) {
  return (
    <span
      data-testid="stash-graph-marker"
      className={cn(
        "absolute top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md border border-dashed bg-white shadow-sm dark:bg-neutral-800",
        tone === "active"
          ? "border-amber-500 text-amber-500 dark:border-amber-300 dark:text-amber-300"
          : "border-neutral-400 text-neutral-400 dark:border-neutral-500 dark:text-neutral-500",
      )}
      style={{ left }}
      aria-hidden="true"
    >
      <StashIcon className="h-3.5 w-3.5" />
    </span>
  );
}

/** A collapsed pointer to stashes whose base is outside the loaded history;
 * clicking opens the navigator where they're listed in full. */
export function StashFallbackRow({
  count,
  top,
  rowHeight,
  graphColW,
  columnLayout,
  nodeX,
  dimmed,
}: {
  count: number;
  top: number;
  rowHeight: number;
  graphColW: number;
  columnLayout?: GraphColumnLayout;
  nodeX: number;
  dimmed: boolean;
}) {
  const { t } = useTranslation("graph");
  const openNav = useUi((state) => state.openNav);
  const layout =
    columnLayout ??
    computeColumnLayout(DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, graphColW);
  const { visibility, cssWidths } = layout;

  const fallbackCountBadge = (
    <span className="flex h-[22px] items-center whitespace-nowrap rounded-md bg-neutral-100 px-1.5 font-mono text-[11px] font-semibold text-neutral-600 dark:bg-white/10 dark:text-neutral-300">
      {count}
    </span>
  );
  const fallbackBadge = (
    <span className="flex h-[22px] items-center whitespace-nowrap rounded-md bg-neutral-100 px-1.5 font-mono text-[11px] font-semibold text-neutral-600 dark:bg-white/10 dark:text-neutral-300">
      {count} {t("rows.stashesLabel")}
    </span>
  );

  return (
    <button
      type="button"
      aria-label={`${count} ${t("rows.stashesOutside", { count })}`}
      className={cn(
        "group absolute left-0 flex w-full cursor-pointer select-none items-stretch text-left transition-opacity hover:bg-black/[0.025] dark:hover:bg-white/[0.025]",
        focusRing,
        dimmed && "opacity-25 hover:opacity-100 focus-visible:opacity-100",
      )}
      style={{ top, height: rowHeight }}
      onClick={openNav}
    >
      {visibility.branchTag && (
        <div
          className="z-10 flex shrink-0 items-center overflow-hidden px-2"
          style={{ width: cssWidths.branchTag }}
        >
          {!visibility.message && fallbackBadge}
        </div>
      )}
      {visibility.graph && (
        <div className="relative z-10 shrink-0" style={{ width: cssWidths.graph }}>
          <StashGraphMarker tone="muted" left={nodeX} />
        </div>
      )}
      {visibility.message && (
        <div className="z-10 flex min-w-0 flex-1 items-center gap-2.5 px-3.5">
          <span className="flex h-[22px] items-center whitespace-nowrap rounded-md bg-neutral-100 px-1.5 font-mono text-[11px] font-semibold text-neutral-600 dark:bg-white/10 dark:text-neutral-300">
            {count}
          </span>
          <span className="min-w-0 truncate text-[13px] text-neutral-500 dark:text-neutral-400">
            {t("rows.stashesOutside", { count })}
          </span>
        </div>
      )}
      {visibility.author && (
        <div
          style={{ width: cssWidths.author }}
          className="z-10 flex shrink-0 items-center overflow-hidden px-3 text-xs text-neutral-400"
        >
          {!visibility.message && !visibility.branchTag ? fallbackBadge : "—"}
        </div>
      )}
      {visibility.date && (
        <div
          style={layout.isCustom ? { width: cssWidths.date } : undefined}
          className="z-10 flex shrink-0 items-center justify-end pl-2 pr-4 text-xs text-neutral-400"
        >
          {t("rows.stashesLabel")}
        </div>
      )}
      {visibility.sha && (
        <div
          style={{ width: cssWidths.sha }}
          className="z-10 flex shrink-0 items-center justify-end overflow-hidden pl-2 pr-4 font-mono text-xs text-neutral-400"
        >
          {!visibility.message && !visibility.branchTag && !visibility.author && !visibility.date
            ? fallbackCountBadge
            : "—"}
        </div>
      )}
    </button>
  );
}

/** One commit of a dangling stash's bounded first-parent context chain, shown
 * between the stash and the commit where it rejoins the visible graph. */
export function StashContextRow({
  commit,
  top,
  rowHeight,
  graphColW,
  columnLayout,
  dateShowTime = false,
  nodeX,
  dimmed,
}: {
  commit: StashContextCommit;
  top: number;
  rowHeight: number;
  graphColW: number;
  columnLayout?: GraphColumnLayout;
  dateShowTime?: boolean;
  nodeX: number;
  dimmed: boolean;
}) {
  useTranslation("graph");
  const openStackedReview = useUi((state) => state.openStackedReview);
  const layout =
    columnLayout ??
    computeColumnLayout(DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, graphColW);
  const { visibility, cssWidths } = layout;

  return (
    <button
      type="button"
      aria-label={commit.summary}
      className={cn(
        "group absolute left-0 flex w-full cursor-pointer select-none items-stretch text-left transition-opacity hover:bg-black/[0.025] dark:hover:bg-white/[0.025]",
        focusRing,
        dimmed && "opacity-25 hover:opacity-100 focus-visible:opacity-100",
      )}
      style={{ top, height: rowHeight }}
      onClick={() => openStackedReview(commit.id, commit.summary)}
    >
      {visibility.branchTag && (
        <div
          className="z-10 flex shrink-0 items-center overflow-hidden px-2 font-mono text-[11px] text-neutral-400"
          style={{ width: cssWidths.branchTag }}
        >
          {!visibility.message && commit.shortId}
        </div>
      )}
      {visibility.graph && (
        <div className="relative z-10 shrink-0" style={{ width: cssWidths.graph }}>
          <span
            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-amber-500 shadow-sm dark:border-neutral-800 dark:bg-amber-300"
            style={{ left: nodeX }}
            aria-hidden="true"
          />
        </div>
      )}
      {visibility.message && (
        <div className="z-10 flex min-w-0 flex-1 items-center gap-1.5 px-3.5">
          <span className="min-w-0 truncate text-[13px] text-neutral-600 dark:text-neutral-300">
            <HighlightMatch text={commit.summary} query="" />
          </span>
        </div>
      )}
      {visibility.author && (
        <div
          style={{ width: cssWidths.author }}
          className="z-10 flex shrink-0 items-center overflow-hidden px-3 font-mono text-[11px] text-neutral-400"
        >
          {!visibility.message && !visibility.branchTag ? commit.shortId : "—"}
        </div>
      )}
      {visibility.date && (
        <div
          data-testid="stash-context-date-cell"
          title={formatFullDate(commit.timestamp)}
          style={layout.isCustom ? { width: cssWidths.date } : undefined}
          className="z-10 flex shrink-0 items-center justify-end overflow-hidden whitespace-nowrap pl-2 pr-4 font-mono text-xs text-neutral-400"
        >
          <span className="truncate">{formatDate(commit.timestamp, { showTime: dateShowTime })}</span>
        </div>
      )}
      {visibility.sha && (
        <div
          style={{ width: cssWidths.sha }}
          className="z-10 flex shrink-0 items-center justify-end whitespace-nowrap pl-2 pr-4 font-mono text-xs text-neutral-400"
        >
          {commit.id.slice(0, 7)}
        </div>
      )}
    </button>
  );
}
