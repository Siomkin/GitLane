import type { MouseEvent as ReactMouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { StashContextCommit, StashEntry } from "@/lib/api";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi, MenuKind } from "@/store/ui";
import { HighlightMatch } from "@/components/ui/HighlightMatch";
import { EditIcon, StashIcon } from "@/components/ui/icons";
import { StashRenameField } from "@/components/navigation/StashRenameField";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  computeColumnLayout,
  type GraphColumnLayout,
} from "./columns";
import { formatDate, formatFullDate } from "./historyRowShared";

/** A stash anchored next to its base commit. Click selects it (the inspector
 * shows its file list); right-click opens apply/pop/drop. */
export function StashRow({
  stash,
  top,
  rowHeight,
  graphColW,
  columnLayout,
  nodeX,
  selected,
  focused,
  flash,
  dimmed,
  onSelect,
}: {
  stash: StashEntry;
  top: number;
  rowHeight: number;
  graphColW: number;
  columnLayout?: GraphColumnLayout;
  nodeX: number;
  selected: boolean;
  focused: boolean;
  flash: boolean;
  /** A commit search is active — a stash is never a commit match, so fade it
   * with the rest of the non-matching list. */
  dimmed: boolean;
  onSelect: (id: string, mods: { shift?: boolean; additive?: boolean }) => void;
}) {
  const { t } = useTranslation(["graph", "navigation"]);
  const openMenu = useUi((s) => s.openMenu);
  const isRenaming = useUi((s) => s.renamingStashOid === stash.oid);
  const startStashRename = useUi((s) => s.startStashRename);
  const endStashRename = useUi((s) => s.endStashRename);
  const showToast = useUi((s) => s.showToast);
  const renameStash = useRepo((s) => s.renameStash);
  const layout =
    columnLayout ??
    computeColumnLayout(DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, graphColW);
  const { visibility, widths } = layout;
  const select = (e: ReactMouseEvent<HTMLDivElement>) =>
    onSelect(stash.oid, { shift: e.shiftKey, additive: e.metaKey || e.ctrlKey });
  const saveRename = async (name: string) => {
    try {
      await renameStash(stash.oid, name);
    } catch (e) {
      showToast(e, "error");
    } finally {
      endStashRename();
    }
  };

  const stashBadge = (
    <span className="flex h-[22px] items-center whitespace-nowrap rounded-md bg-amber-100 px-1.5 font-mono text-[11px] font-semibold text-amber-700 dark:bg-amber-400/15 dark:text-amber-300">
      stash@&#123;{stash.index}&#125;
    </span>
  );

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`stash@{${stash.index}} ${stash.message}`}
      className={cn(
        "group absolute left-0 flex w-full cursor-pointer select-none items-stretch text-left transition-opacity hover:bg-black/[0.025] dark:hover:bg-white/[0.025]",
        focusRing,
        selected && "bg-[var(--accent-soft)]",
        focused && "bg-[var(--accent-soft)]",
        flash && "gp-reveal-flash",
        dimmed && !selected && !focused && "opacity-25 hover:opacity-100 focus-visible:opacity-100",
      )}
      style={{ top, height: rowHeight }}
      onClick={select}
      onKeyDown={(e) => {
        if (isRenaming) return;
        if (e.key !== "Enter" && e.key !== " ") return;
        // Same as the commit rows: only ⌘/Ctrl+Enter goes to the Review
        // shortcut; ⌘/Ctrl+Space still additive-selects.
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) return;
        e.preventDefault();
        onSelect(stash.oid, { shift: e.shiftKey, additive: e.metaKey || e.ctrlKey });
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ kind: MenuKind.Stash, state: { x: e.clientX, y: e.clientY, oid: stash.oid, message: stash.message } });
      }}
    >
      <div
        className={cn(
          "absolute bottom-0 left-0 top-0 w-[3px]",
          focused ? "bg-[var(--accent)]" : selected && "bg-[color:var(--accent)]/50",
        )}
      />
      {visibility.branchTag && (
        <div
          className="z-10 flex shrink-0 items-center overflow-hidden px-2"
          style={{ width: widths.branchTag }}
        >
          {!visibility.message && stashBadge}
        </div>
      )}
      {visibility.graph && (
        <div className="relative z-10 shrink-0" style={{ width: layout.graphColW }}>
          <StashGraphMarker tone="active" left={nodeX} />
        </div>
      )}
      {visibility.message && (
        <div className="z-10 flex min-w-0 flex-1 items-center gap-2.5 px-3.5">
          {stashBadge}
          {isRenaming ? (
            <StashRenameField
              message={stash.message}
              onSave={saveRename}
              onCancel={endStashRename}
            />
          ) : (
            <>
              <span className="min-w-0 truncate text-[13px] text-neutral-500 dark:text-neutral-400">
                {stash.message}
              </span>
              <button
                type="button"
                aria-label={t("navigation:navigator.stashRow.renameAriaLabel")}
                onClick={(e) => {
                  e.stopPropagation();
                  startStashRename(stash.oid);
                }}
                onKeyDown={(e) => e.stopPropagation()}
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded text-neutral-400 opacity-0 transition-opacity hover:bg-black/5 hover:text-neutral-700 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 dark:text-neutral-500 dark:hover:bg-white/10 dark:hover:text-neutral-200",
                  focusRing,
                )}
              >
                <EditIcon className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      )}
      {visibility.author && (
        <div
          style={{ width: widths.author }}
          className="z-10 flex shrink-0 items-center overflow-hidden px-3 text-xs text-neutral-400"
        >
          {!visibility.message && !visibility.branchTag ? stashBadge : "—"}
        </div>
      )}
      {visibility.date && (
        <div
          style={layout.isCustom ? { width: widths.date } : undefined}
          className="z-10 flex shrink-0 items-center justify-end pl-2 pr-4 text-xs text-neutral-400"
        >
          {t("rows.stashLabel")}
        </div>
      )}
      {visibility.sha && (
        <div
          style={{ width: widths.sha }}
          className="z-10 flex shrink-0 items-center justify-end pl-2 pr-4 font-mono text-xs text-neutral-400"
        >
          {stash.oid.slice(0, 7)}
        </div>
      )}
    </div>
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
  const { visibility, widths } = layout;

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
          style={{ width: widths.branchTag }}
        >
          {!visibility.message && fallbackBadge}
        </div>
      )}
      {visibility.graph && (
        <div className="relative z-10 shrink-0" style={{ width: layout.graphColW }}>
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
          style={{ width: widths.author }}
          className="z-10 flex shrink-0 items-center overflow-hidden px-3 text-xs text-neutral-400"
        >
          {!visibility.message && !visibility.branchTag ? fallbackBadge : "—"}
        </div>
      )}
      {visibility.date && (
        <div
          style={layout.isCustom ? { width: widths.date } : undefined}
          className="z-10 flex shrink-0 items-center justify-end pl-2 pr-4 text-xs text-neutral-400"
        >
          {t("rows.stashesLabel")}
        </div>
      )}
      {visibility.sha && (
        <div
          style={{ width: widths.sha }}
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

function StashGraphMarker({ tone, left }: { tone: "active" | "muted"; left: number }) {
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

/** One commit of a dangling stash's bounded first-parent context chain, shown
 * between the stash and the commit where it rejoins the visible graph. */
export function StashContextRow({
  commit,
  top,
  rowHeight,
  graphColW,
  columnLayout,
  nodeX,
  dimmed,
}: {
  commit: StashContextCommit;
  top: number;
  rowHeight: number;
  graphColW: number;
  columnLayout?: GraphColumnLayout;
  nodeX: number;
  dimmed: boolean;
}) {
  useTranslation("graph");
  const openStackedReview = useUi((state) => state.openStackedReview);
  const layout =
    columnLayout ??
    computeColumnLayout(DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, graphColW);
  const { visibility, widths } = layout;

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
          style={{ width: widths.branchTag }}
        >
          {!visibility.message && commit.shortId}
        </div>
      )}
      {visibility.graph && (
        <div className="relative z-10 shrink-0" style={{ width: layout.graphColW }}>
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
          style={{ width: widths.author }}
          className="z-10 flex shrink-0 items-center overflow-hidden px-3 font-mono text-[11px] text-neutral-400"
        >
          {!visibility.message && !visibility.branchTag ? commit.shortId : "—"}
        </div>
      )}
      {visibility.date && (
        <div
          data-testid="stash-context-date-cell"
          title={formatFullDate(commit.timestamp)}
          style={layout.isCustom ? { width: widths.date } : undefined}
          className="z-10 flex shrink-0 items-center justify-end overflow-hidden whitespace-nowrap pl-2 pr-4 font-mono text-xs text-neutral-400"
        >
          <span className="truncate">{formatDate(commit.timestamp)}</span>
        </div>
      )}
      {visibility.sha && (
        <div
          style={{ width: widths.sha }}
          className="z-10 flex shrink-0 items-center justify-end whitespace-nowrap pl-2 pr-4 font-mono text-xs text-neutral-400"
        >
          {commit.id.slice(0, 7)}
        </div>
      )}
    </button>
  );
}
