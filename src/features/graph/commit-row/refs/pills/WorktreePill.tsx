import { useTranslation } from "react-i18next";
import { beginBranchPointerDrag } from "@/hooks/branchPointerDrag";
import { useUi, MenuKind } from "@/store/ui";
import { TreeIcon } from "@/components/ui/icons";
import type { DetachedWorktreeAt } from "@/features/graph/commit-row/useDetachedWorktrees";
import { WorktreeDirtyDot } from "./WorktreeDirtyDot";

/** Marker for a detached worktree parked on this commit — the only visual trace
 * such a checkout leaves in the graph (it has no branch, so no ref pill).
 * Dashed border to read as "a place, not a ref"; draggable onto branches,
 * remote refs, or commits to rebase or fast-forward in place. Right-click opens
 * the worktree menu (open / copy path / remove), mirroring the navigator row; a
 * plain click falls through and selects the commit row like empty row space. */
export function WorktreePill({ wt }: { wt: DetachedWorktreeAt }) {
  const { t } = useTranslation("graph");
  const openMenu = useUi((s) => s.openMenu);
  const title = t(
    wt.dirty ? "rows.worktreeDetachedDirtyTitle" : "rows.worktreeDetachedTitle",
    { path: wt.path },
  );
  return (
    <span
      draggable={false}
      data-worktree-drag-path={wt.path}
      className="flex h-[22px] max-w-[220px] shrink-0 cursor-grab select-none items-center gap-1 overflow-hidden whitespace-nowrap rounded-md border border-dashed border-black/20 bg-[var(--pill)] pl-1.5 pr-2 text-[11px] font-medium text-neutral-500 dark:border-white/20 dark:text-neutral-400"
      title={title}
      onPointerDown={(e) => {
        beginBranchPointerDrag({
          source: { kind: "worktree", path: wt.path, name: wt.name, headOid: wt.headOid },
          event: e,
          stopPropagation: true,
        });
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openMenu({ kind: MenuKind.Worktree, state: { x: e.clientX, y: e.clientY, path: wt.path, name: wt.name, isMain: wt.isMain } });
      }}
    >
      <TreeIcon className="h-3 w-3 shrink-0 text-neutral-400" />
      <span className="min-w-0 truncate">{wt.name}</span>
      {wt.dirty && <WorktreeDirtyDot />}
    </span>
  );
}
