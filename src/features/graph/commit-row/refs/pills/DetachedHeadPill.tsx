import { useTranslation } from "react-i18next";
import { beginBranchPointerDrag } from "@/hooks/branchPointerDrag";
import { isActiveWorktreePath, worktreeName } from "@/lib/worktrees";
import { useRepo } from "@/store/repo";
import { PillGlyph } from "./PillGlyph";

/** Marker for the checked-out commit while HEAD is detached. A branch checkout
 * is labelled by its branch pill's accent ✓, but a detached HEAD has no ref —
 * and the open worktree's own pill is deliberately excluded from the graph — so
 * without this the commit you are sitting on carries no label at all (the
 * avatar's HEAD ring is the only hint). Accent-toned like the current-branch
 * pill; draggable onto branches, remote refs, or commits to rebase or
 * fast-forward the active detached worktree in place. */
export function DetachedHeadPill() {
  const { t } = useTranslation("graph");
  const summary = useRepo((s) => s.summary);
  const worktrees = useRepo((s) => s.worktrees);
  const activeWorktree = worktrees.find((wt) => isActiveWorktreePath(summary, wt.path)) ?? null;
  const path = activeWorktree?.path ?? summary?.workdir ?? summary?.path ?? null;
  const headOid = summary?.headOid ?? activeWorktree?.head ?? null;
  const label = activeWorktree ? worktreeName(activeWorktree, worktrees) : t("rows.detachedHeadBadge");
  const canDrag = !!path && !!headOid && !activeWorktree?.bare && !activeWorktree?.prunable;
  return (
    <span
      draggable={false}
      data-worktree-drag-path={canDrag ? path : undefined}
      className={
        canDrag
          ? "flex h-[22px] shrink-0 cursor-grab select-none items-center gap-1 overflow-hidden whitespace-nowrap rounded-md bg-[var(--accent)] pl-1 pr-2 text-[11px] font-medium text-white shadow-sm"
          : "flex h-[22px] shrink-0 select-none items-center gap-1 overflow-hidden whitespace-nowrap rounded-md bg-[var(--accent)] pl-1 pr-2 text-[11px] font-medium text-white shadow-sm"
      }
      title={t("rows.detachedHeadTitle")}
      onPointerDown={
        canDrag
          ? (e) => {
              beginBranchPointerDrag({
                source: { kind: "worktree", path, name: label, headOid },
                event: e,
                stopPropagation: true,
              });
            }
          : undefined
      }
    >
      <PillGlyph icon="current" />
      <span className="min-w-0 truncate">{t("rows.detachedHeadBadge")}</span>
    </span>
  );
}
