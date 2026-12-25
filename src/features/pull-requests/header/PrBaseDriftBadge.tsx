import { useState } from "react";
import { useTranslation } from "react-i18next";
import { headStateOf } from "@/lib/api";
import { cn } from "@/lib/cn";
import { findOtherBranchWorktree } from "@/lib/graphActions";
import { localized } from "@/lib/i18n";
import { repoLabel } from "@/lib/paths";
import type { PrSummary } from "@/lib/prs";
import { useMergeConflictPreview } from "@/hooks/useMergeConflictPreview";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { MergePreviewFiles } from "@/components/chrome/merge-preview";
import { confirmCheckoutPrereq } from "@/components/chrome/overlays/menus/checkoutPrereq";
import { useBranchOp } from "@/components/chrome/overlays/shared";
import { ChevronRightIcon, WarningIcon } from "@/components/ui/icons";
import { prBaseMerge } from "./prBaseMerge";
import { outlineBtn } from "./prActionStyles";

/** How far the PR's base has moved past its local branch, and whether merging
 * the base in would conflict. Hidden while the branch has everything. */
export function PrBaseDriftBadge({ pr }: { pr: PrSummary }) {
  const { t } = useTranslation(["conflicts", "navigation"]);
  const summary = useRepo((s) => s.summary);
  const branches = useRepo((s) => s.branches);
  const worktrees = useRepo((s) => s.worktrees);
  const prRemote = useRepo((s) => s.forge?.prRemote ?? null);
  const mergeInto = useRepo((s) => s.mergeInto);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const run = useBranchOp();
  const [open, setOpen] = useState(false);
  const [merging, setMerging] = useState(false);

  const merge = prBaseMerge(pr, branches, prRemote);
  const preview = useMergeConflictPreview(
    summary?.path ?? null,
    merge?.headOid ?? null,
    merge?.baseOid ?? null,
  );
  if (!summary || !merge || !preview || preview.behindCount === 0) return null;

  const { base } = merge;
  const { available, conflicts, truncated, behindCount } = preview;
  const ahead = t("mergePreview.baseAhead", { base, count: behindCount });
  if (conflicts.length === 0) {
    return (
      <p className="mt-3 text-[12px] text-neutral-500 dark:text-neutral-400">
        {available ? `${ahead} · ${t("mergePreview.mergesCleanly")}` : ahead}
      </p>
    );
  }

  const held = findOtherBranchWorktree(worktrees, pr.branch, summary.workdir ?? summary.path);
  const head = headStateOf(summary);
  const startMerge = () =>
    confirmCheckoutPrereq({
      headBranch: head.kind === "branch" ? head.branch : null,
      branch: pr.branch,
      operation: localized("navigation:menus.actionMenu.mergeOperation", { from: base, to: pr.branch }),
      confirmLabel: localized("navigation:menus.actionMenu.checkoutAndMerge"),
      requestConfirm,
      proceed: () => {
        setMerging(true);
        void run(() => mergeInto(base, pr.branch)).finally(() => setMerging(false));
      },
    });

  return (
    <div className="mt-3 rounded-lg border border-[var(--nf-warning)]/30 bg-[var(--nf-warning-soft)] text-[12px]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] dark:text-neutral-100"
      >
        <WarningIcon aria-hidden className="h-4 w-4 flex-none text-[color:var(--nf-warning)]" />
        <span className="min-w-0 flex-1">
          {ahead} ·{" "}
          <span className="font-semibold text-[color:var(--nf-warning)]">
            {t(truncated ? "mergePreview.wouldConflictPlus" : "mergePreview.wouldConflict", {
              count: conflicts.length,
            })}
          </span>
        </span>
        <span className="flex flex-none items-center gap-1 font-semibold text-[color:var(--nf-warning)]">
          {t("mergePreview.show")}
          <ChevronRightIcon aria-hidden className={cn("h-3 w-3 transition-transform", open && "rotate-90")} />
        </span>
      </button>
      {open && (
        <div className="px-2.5 pb-2.5">
          <MergePreviewFiles files={conflicts} />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-neutral-500 dark:text-neutral-400">
              {held
                ? t("navigation:menus.actionMenu.heldInWorktreeFull", { branch: pr.branch, worktree: repoLabel(held.path) })
                : t("mergePreview.mergeHint")}
            </span>
            <button
              type="button"
              disabled={!!held || merging}
              aria-busy={merging}
              onClick={startMerge}
              className={cn(outlineBtn, "flex-none")}
            >
              {t("mergePreview.mergeAndResolve")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
