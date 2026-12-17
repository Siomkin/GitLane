import { useTranslation } from "react-i18next";
import { beginBranchPointerDrag } from "@/hooks/branchPointerDrag";
import { BranchKind } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { BranchDragRef } from "@/lib/graphActions";
import { focusRing } from "@/lib/ui";
import { isDetachedWorktree } from "@/lib/worktrees";
import { useUi, MenuKind } from "@/store/ui";
import { useTruncatedTooltip } from "@/components/chrome/overlays";
import { HighlightMatch } from "@/components/ui/HighlightMatch";
import { MoreVerticalIcon, TreeIcon } from "@/components/ui/icons";
import type { WorktreeItem } from "@/components/navigation/branch-navigator/useNavigatorSections";
import { useRevealNavigate } from "@/components/navigation/branch-navigator/useRowActions";

/** A worktree row — two lines so sibling worktrees are distinguishable: the
 * checked-out branch (or directory name when detached) over its absolute path.
 * Left-click reveals the worktree's tip in the graph and highlights the row —
 * the same navigate-and-highlight behaviour as the branch / remote / tag rows,
 * so the whole navigator is consistent. Actually *switching* the app to the
 * worktree lives on the kebab (⋮) / right-click menu ("Open worktree" / "Open in
 * new tab"), alongside copy-path and remove (so removal isn't hidden behind a
 * right-click only — GL-61). The leading badges separate current / main /
 * detached. */
export function WorktreeRow({
  wt,
  oid,
  isActive,
  label,
  query = "",
}: WorktreeItem & { query?: string }) {
  const { t } = useTranslation("navigation");
  const reveal = useRevealNavigate();
  const openUiMenu = useUi((s) => s.openMenu);
  const tip = useTruncatedTooltip(label);
  // The kebab and right-click share one entry point — same menu, same payload.
  const openMenu = (x: number, y: number) =>
    openUiMenu({ kind: MenuKind.Worktree, state: { x, y, path: wt.path, name: label, isMain: wt.isMain } });
  const dragSource: BranchDragRef | null =
    wt.bare || wt.prunable
      ? null
      : wt.branch
        ? { kind: BranchKind.Local, name: wt.branch }
        : wt.head
          ? { kind: "worktree", path: wt.path, name: label, headOid: wt.head }
          : null;
  return (
    // Presentational wrapper holding two SIBLING controls — the reveal row and
    // the kebab — the same structure as BranchRow, so no real button nests
    // inside `role="button"` and neither needs stopPropagation shims.
    <div
      className={cn(
        "group relative rounded-lg transition-opacity",
        isActive ? "bg-[var(--accent-soft)]" : "hover:bg-black/5 dark:hover:bg-white/5",
      )}
    >
      <div
        {...tip}
        draggable={false}
        data-worktree-drag-path={dragSource?.kind === "worktree" ? wt.path : undefined}
        role="button"
        tabIndex={0}
        aria-label={
          isActive
            ? t("navigator.worktreeRow.currentAriaLabel", { label })
            : t("navigator.worktreeRow.revealAriaLabel", { label })
        }
        className={cn(
          "flex min-h-[2.75rem] cursor-pointer flex-col justify-center gap-0.5 rounded-lg px-2 py-1 text-[13px]",
          focusRing,
          isActive ? "font-medium text-[color:var(--accent)]" : "text-neutral-600 dark:text-neutral-300",
        )}
        onPointerDown={
          dragSource
            ? (e) => {
                beginBranchPointerDrag({ source: dragSource, event: e });
              }
            : undefined
        }
        onClick={() => reveal(oid)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            reveal(oid);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          openMenu(e.clientX, e.clientY);
        }}
      >
        {/* Right padding keeps the first line clear of the kebab layered over it. */}
        <div className="flex items-center gap-2 pr-6">
          <TreeIcon className={cn("h-3.5 w-3.5 shrink-0", !isActive && "text-neutral-400")} />
          <span data-truncate className="min-w-0 flex-1 truncate">
            <HighlightMatch text={label} query={query} />
          </span>
          {isActive && <span className="shrink-0 text-[10px] font-medium">{t("navigator.worktreeRow.currentBadge")}</span>}
          {wt.isMain && <span className="shrink-0 text-[10px] font-medium text-neutral-400">{t("navigator.worktreeRow.mainBadge")}</span>}
          {isDetachedWorktree(wt) && (
            // No branch is checked out here — flag it, since the label falls back
            // to a directory name and otherwise reads like any other worktree.
            <span
              title={t("navigator.worktreeRow.detachedTitle")}
              className="shrink-0 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
            >
              {t("navigator.worktreeRow.detachedBadge")}
            </span>
          )}
        </div>
        {/* Absolute path as secondary text (+ full path on hover) so sibling
            worktrees that share a branch-less label stay distinguishable. */}
        <div className="truncate pl-[1.375rem] text-[11px] font-normal text-neutral-400" title={wt.path}>
          {wt.path}
        </div>
      </div>
      {/* Visible affordance for the worktree menu (open / copy path / remove) so
          those actions aren't reachable by right-click alone. */}
      <button
        type="button"
        aria-haspopup="menu"
        aria-label={t("navigator.worktreeRow.actionsAriaLabel", { label })}
        className={cn(
          "absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-md text-neutral-400 transition hover:bg-black/10 hover:text-neutral-600 dark:hover:bg-white/10 dark:hover:text-neutral-200",
          focusRing,
        )}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          openMenu(r.left, r.bottom + 4);
        }}
      >
        <MoreVerticalIcon className="h-4 w-4" />
      </button>
    </div>
  );
}
