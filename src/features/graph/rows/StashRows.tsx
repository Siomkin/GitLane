import type { MouseEvent as ReactMouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { StashEntry } from "@/lib/api";
import { cn } from "@/lib/cn";
import { isMac } from "@/lib/platform";
import { ShortcutId, matchesContextualEvent, shortcutById } from "@/lib/shortcuts";
import { focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi, MenuKind } from "@/store/ui";
import { EditIcon } from "@/components/ui/icons";
import { StashRenameField } from "@/components/navigation/StashRenameField";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  computeColumnLayout,
  type GraphColumnLayout,
} from "@/features/graph/columns";
import { StashGraphMarker } from "./StashContextRows";

export { StashFallbackRow, StashContextRow } from "./StashContextRows";

const GRAPH_SELECT = shortcutById(ShortcutId.GraphSelect);
const GRAPH_SELECT_ADDITIVE = shortcutById(ShortcutId.GraphSelectAdditive);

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
  const isRenaming = useUi(
    (s) => s.renamingStash?.oid === stash.oid && s.renamingStash.surface === "graph",
  );
  const startStashRename = useUi((s) => s.startStashRename);
  const endStashRename = useUi((s) => s.endStashRename);
  const showToast = useUi((s) => s.showToast);
  const renameStash = useRepo((s) => s.renameStash);
  const layout =
    columnLayout ??
    computeColumnLayout(DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, graphColW);
  const { visibility, cssWidths } = layout;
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
      &#123;{stash.index}&#125;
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
        const isAdditive =
          matchesContextualEvent(GRAPH_SELECT_ADDITIVE, e, isMac) ||
          (!e.altKey && (e.code === "Space" || e.key === " ") && (e.metaKey || e.ctrlKey));
        if (!isAdditive && !matchesContextualEvent(GRAPH_SELECT, e, isMac)) return;
        e.preventDefault();
        onSelect(stash.oid, { shift: e.shiftKey, additive: isAdditive });
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({
          kind: MenuKind.Stash,
          state: { x: e.clientX, y: e.clientY, oid: stash.oid, message: stash.message, surface: "graph" },
        });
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
          style={{ width: cssWidths.branchTag }}
        >
          {!visibility.message && stashBadge}
        </div>
      )}
      {visibility.graph && (
        <div className="relative z-10 shrink-0" style={{ width: cssWidths.graph }}>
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
                  startStashRename(stash.oid, "graph");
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
          style={{ width: cssWidths.author }}
          className="z-10 flex shrink-0 items-center overflow-hidden px-3 text-xs text-neutral-400"
        >
          {!visibility.message && !visibility.branchTag ? stashBadge : "—"}
        </div>
      )}
      {visibility.date && (
        <div
          style={layout.isCustom ? { width: cssWidths.date } : undefined}
          className="z-10 flex shrink-0 items-center justify-end pl-2 pr-4 text-xs text-neutral-400"
        >
          {t("rows.stashLabel")}
        </div>
      )}
      {visibility.sha && (
        <div
          style={{ width: cssWidths.sha }}
          className="z-10 flex shrink-0 items-center justify-end pl-2 pr-4 font-mono text-xs text-neutral-400"
        >
          {stash.oid.slice(0, 7)}
        </div>
      )}
      {isRenaming && !visibility.message && (
        <div
          className="absolute inset-0 z-20 flex items-center gap-2.5 bg-white px-3.5 dark:bg-neutral-900"
          onClick={(e) => e.stopPropagation()}
        >
          {stashBadge}
          <StashRenameField
            message={stash.message}
            onSave={saveRename}
            onCancel={endStashRename}
          />
        </div>
      )}
    </div>
  );
}
