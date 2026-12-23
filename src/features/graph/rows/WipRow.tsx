import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useUi, MenuKind } from "@/store/ui";
import { ChangeTypeCounts } from "@/features/changes/ChangeTypeCounts";
import type { ChangeSummary } from "@/lib/changeSummary";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  computeColumnLayout,
  type GraphColumnLayout,
} from "@/features/graph/columns";

/** The synthetic "uncommitted changes" row pinned to the top of history when
 * the working tree is dirty. Clicking it selects the WIP (the right inspector
 * shows the staged/unstaged diff); shift/cmd-click extends the commit selection
 * over it, folding the uncommitted work into the merged diff; right-click opens
 * stage/unstage/commit/stash. */
export function WipRow({
  top,
  rowHeight,
  graphColW,
  columnLayout,
  selected,
  dimmed,
  summary,
  onSelect,
}: {
  top: number;
  rowHeight: number;
  graphColW: number;
  columnLayout?: GraphColumnLayout;
  selected: boolean;
  /** A commit search is active — the WIP is never a commit match, so fade it. */
  dimmed: boolean;
  /** Working-tree changes split by type, painted as "+a ~m −d" beside the badge. */
  summary: ChangeSummary;
  onSelect: (mods: { shift?: boolean; additive?: boolean }) => void;
}) {
  const { t } = useTranslation("graph");
  const openMenu = useUi((s) => s.openMenu);
  const layout =
    columnLayout ??
    computeColumnLayout(DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, graphColW);
  const { visibility, cssWidths } = layout;
  const wipBadge = (
    <span className="flex h-[22px] items-center whitespace-nowrap rounded-md bg-amber-100 px-2 font-mono text-[11px] font-semibold text-amber-700 dark:bg-amber-400/15 dark:text-amber-300">
      {t("rows.wipBadge")}
    </span>
  );

  return (
    <button
      type="button"
      aria-label={t("rows.wipBadge")}
      className={cn(
        "group absolute left-0 flex w-full cursor-pointer items-stretch text-left transition-opacity hover:bg-black/[0.025] dark:hover:bg-white/[0.025]",
        focusRing,
        selected && "bg-[var(--accent-soft)]",
        dimmed && !selected && "opacity-25 hover:opacity-100 focus-visible:opacity-100",
      )}
      style={{ top, height: rowHeight }}
      onClick={(e) => onSelect({ shift: e.shiftKey, additive: e.metaKey || e.ctrlKey })}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ kind: MenuKind.Wip, state: { x: e.clientX, y: e.clientY } });
      }}
    >
      <div className={cn("absolute bottom-0 left-0 top-0 w-[3px]", selected && "bg-[var(--accent)]")} />
      {visibility.branchTag && (
        <div
          className="z-10 flex shrink-0 items-center gap-1.5 overflow-hidden px-2"
          style={{ width: cssWidths.branchTag }}
        >
          {!visibility.message && wipBadge}
        </div>
      )}
      {visibility.graph && <div className="shrink-0" style={{ width: cssWidths.graph }} />}
      {visibility.message && (
        <div className="z-10 flex min-w-0 flex-1 items-center gap-1.5 px-3.5">
          {wipBadge}
          <ChangeTypeCounts summary={summary} />
        </div>
      )}
      {visibility.author && (
        <div
          style={{ width: cssWidths.author }}
          className="z-10 flex shrink-0 items-center overflow-hidden px-3 text-xs text-neutral-400"
        >
          {!visibility.message && !visibility.branchTag ? wipBadge : "—"}
        </div>
      )}
      {visibility.date && (
        <div
          style={layout.isCustom ? { width: cssWidths.date } : undefined}
          className="z-10 flex shrink-0 items-center justify-end pl-2 pr-4 text-xs text-neutral-400"
        >
          {t("rows.wipNow")}
        </div>
      )}
      {visibility.sha && (
        <div
          style={{ width: cssWidths.sha }}
          className="z-10 flex shrink-0 items-center justify-end overflow-hidden pl-2 pr-4 font-mono text-xs text-neutral-400"
        >
          {!visibility.message && !visibility.branchTag && !visibility.author && !visibility.date
            ? wipBadge
            : "—"}
        </div>
      )}
    </button>
  );
}
