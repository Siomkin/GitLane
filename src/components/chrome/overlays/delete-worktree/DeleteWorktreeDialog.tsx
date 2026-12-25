// The delete-branch-and-worktree modal (GL-107): one dialog carrying the whole
// flow — preview the destructive impact and confirm, watch the live step
// checklist (remove worktree → delete branch → refresh) while the two-phase
// backend op runs; on success it closes itself, on failure it explains why. Closing it
// mid-run is safe: the delete keeps going and its result lands as a toast (see
// useDeleteWorktreeRun). Follows the GL-105 hand-off / GL-106 sign-in shell and
// the shared step checklist.

import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  DIALOG_LAYER,
  DialogCloseRow,
  LARGE_DANGER_BUTTON,
  LARGE_SECONDARY_BUTTON,
  ModalFrame,
} from "@/components/chrome/overlays/dialogs/frame";

import { type DeleteBranchPreview, type RemoveWorktreePreview } from "@/lib/api";
import { cn } from "@/lib/cn";
import { localizePreviewLine, resolveText } from "@/lib/i18n";
import { basename } from "@/lib/paths";
import {
  BranchIcon,
  TrashIcon,
  WarningIcon,
} from "@/components/ui/icons";
import { InlineSpinner } from "@/components/ui/Loading";
import { useRepo } from "@/store/repo";
import { useUi, type DeleteWorktreeRequest } from "@/store/ui";
import { buildRemoveWorktreeConfirm } from "@/components/chrome/overlays/menus/removeWorktreeConfirm";
import { OutcomeBadge, StepList, useCloseWhenDone } from "@/components/chrome/overlays/progress";
import {
  deleteWorktreeStepLabels,
  deleteWorktreeStepStatus,
} from "./steps";
import { useDeleteWorktreeRun } from "./useDeleteWorktreeRun";

export function DeleteWorktreeDialog() {
  const req = useUi((s) => s.deleteWorktree);
  if (!req) return null;
  // Keyed so reopening (or a different branch) always starts a fresh flow.
  return <DeleteWorktreeDialogBody key={`${req.branch}@${req.worktreePath}`} req={req} />;
}

/** Dual-lease impact: branch tip + worktree removal. Fail closed until both resolve. */
type PreviewState =
  | { kind: "loading" }
  | {
      kind: "ready";
      branch: DeleteBranchPreview;
      worktree: RemoveWorktreePreview;
    }
  | { kind: "requiresForce" }
  | { kind: "error"; error: string };

function DeleteWorktreeDialogBody({ req }: { req: DeleteWorktreeRequest }) {
  const { t } = useTranslation("graph");
  const closeDeleteWorktree = useUi((s) => s.closeDeleteWorktree);
  // A background delete from a prior, closed dialog may still be running; block a
  // second one and say why, rather than leaving an enabled button that no-ops
  // (the run hook's store latch enforces it; this is the visible half).
  const deleteWorktreeRunning = useUi((s) => s.deleteWorktreeRunning);
  const previewDeleteBranch = useRepo((s) => s.previewDeleteBranch);
  const previewRemoveWorktree = useRepo((s) => s.previewRemoveWorktree);
  const { phase, reached, message, start } = useDeleteWorktreeRun(req);
  const [preview, setPreview] = useState<PreviewState>({ kind: "loading" });
  const stepLabels = deleteWorktreeStepLabels();

  // Fetch both destructive leases for the configure screen (GL-303). A live repo
  // switch or a gone branch/worktree surfaces as the error state (Delete disabled).
  useEffect(() => {
    let alive = true;
    setPreview({ kind: "loading" });
    Promise.all([
      previewDeleteBranch(req.branch),
      previewRemoveWorktree(req.worktreePath),
    ])
      .then(([branch, worktree]) => {
        if (!alive) return;
        if (worktree.requiresForce) {
          setPreview({ kind: "requiresForce" });
          return;
        }
        setPreview({ kind: "ready", branch, worktree });
      })
      .catch((e) => alive && setPreview({ kind: "error", error: String(e) }));
    return () => {
      alive = false;
    };
  }, [previewDeleteBranch, previewRemoveWorktree, req.branch, req.worktreePath]);


  // Success needs no reading: show the ticked list briefly, then close, the
  // same as the branch delete dialog.
  const closeRef = useCloseWhenDone(phase === "done", closeDeleteWorktree);


  const worktreeLeaf = basename(req.worktreePath);

  // The badge tracks the outcome (Codex-style): rose trash while
  // configuring (a destructive confirm), neutral trash while running,
  // green check on success, rose warning on failure.
  const badge = (
    <OutcomeBadge
      tone={phase === "done" ? "success" : phase === "error" ? "failure" : phase === "configure" ? "danger" : "neutral"}
      icon={<TrashIcon className="h-5 w-5" />}
    />
  );

  return (
    <ModalFrame
      z={DIALOG_LAYER.Top}
      label={t("dialogs.deleteWorktree.ariaLabel", { branch: req.branch })}
      // Mid-run a stray backdrop click shouldn't drop the progress view; the
      // explicit close button (and Escape) still work.
      backdropDismiss={phase !== "running"}
      panelClassName="w-[440px]"
      onDismiss={closeDeleteWorktree}
    >
      <DialogCloseRow closeRef={closeRef} onClose={closeDeleteWorktree} badge={badge} />

      {phase === "configure" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.deleteWorktree.configureTitle")}
          </div>
          <div className="mt-2 text-[12.5px] leading-relaxed text-neutral-400">
            <Trans
              t={t}
              i18nKey="dialogs.deleteWorktree.configureDescription"
              values={{ branch: req.branch }}
              components={{
                branch: (
                  <span className="rounded-md bg-black/[0.05] px-1.5 py-0.5 font-mono text-[11.5px] text-neutral-700 dark:bg-white/[0.07] dark:text-neutral-200" />
                ),
              }}
            />
          </div>
          <div className="mt-3.5 overflow-hidden rounded-lg border border-black/[0.07] dark:border-white/[0.08]">
            <div className="flex items-center gap-2 border-b border-black/[0.06] px-3 py-2.5 dark:border-white/[0.07]">
              <BranchIcon className="h-4 w-4 shrink-0 text-neutral-400" />
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-neutral-600 dark:text-neutral-300">
                <Trans
                  t={t}
                  i18nKey="dialogs.deleteWorktree.worktreeRowPrefix"
                  values={{ leaf: worktreeLeaf }}
                  components={{
                    leaf: <span className="font-mono text-[11.5px] text-neutral-500 dark:text-neutral-400" />,
                  }}
                />
              </span>
            </div>
            <ImpactRow state={preview} worktreePath={req.worktreePath} />
          </div>
          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={closeDeleteWorktree}
              className={cn(LARGE_SECONDARY_BUTTON, "flex-1")}
            >
              {t("dialogs.common.cancel")}
            </button>
            <button
              type="button"
              onClick={() => {
                if (preview.kind === "ready") {
                  start(preview.branch.expectedOid, preview.worktree.expectedState);
                }
              }}
              disabled={preview.kind !== "ready" || deleteWorktreeRunning}
              className={cn(LARGE_DANGER_BUTTON, "flex-1")}
            >
              {t("dialogs.deleteWorktree.deleteAnyway")}
            </button>
          </div>
          {deleteWorktreeRunning && (
            <div className="mt-2.5 text-center text-[11.5px] text-neutral-400">
              {t("dialogs.deleteWorktree.anotherDeleteRunning")}
            </div>
          )}
        </>
      )}

      {(phase === "running" || phase === "done") && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {phase === "done"
              ? t("dialogs.deleteWorktree.doneTitle", { branch: req.branch })
              : t("dialogs.deleteWorktree.runningTitle", { branch: req.branch })}
          </div>
          {phase === "running" && (
            <div className="mt-2 text-[12.5px] leading-relaxed text-neutral-400">
              {t("dialogs.deleteWorktree.runningHint")}
            </div>
          )}
          <StepList
            rows={stepLabels.map((label, i) => ({ label, status: deleteWorktreeStepStatus(i, reached, phase === "done") }))}
          />
        </>
      )}

      {phase === "error" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.deleteWorktree.errorTitle")}
          </div>
          <div className="mt-2 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-neutral-400">
            {message}
          </div>
          <button
            type="button"
            autoFocus
            onClick={closeDeleteWorktree}
            className={cn(LARGE_SECONDARY_BUTTON, "mt-5 w-full")}
          >
            {t("dialogs.common.close")}
          </button>
        </>
      )}
    </ModalFrame>
  );
}

/** The lower half of the impact card: a spinner while the preview loads, the
 * amber destructive warning once it's ready, or a rose failure line if it
 * couldn't be computed (Delete stays disabled in that case). */
function ImpactRow({ state, worktreePath }: { state: PreviewState; worktreePath: string }) {
  const { t } = useTranslation("graph");
  if (state.kind === "loading") {
    return (
      <div className="flex items-center gap-2.5 px-3 py-2.5 text-[12.5px] text-neutral-400">
        <InlineSpinner className="h-4 w-4" />
        {t("dialogs.deleteWorktree.checkingPreview")}
      </div>
    );
  }
  if (state.kind === "error" || state.kind === "requiresForce") {
    const error =
      state.kind === "requiresForce"
        ? t("dialogs.deleteWorktree.requiresForceError")
        : state.error;
    return (
      <div className="flex items-start gap-2.5 bg-rose-500/[0.08] px-3 py-2.5 dark:bg-rose-400/[0.07]">
        <WarningIcon className="mt-px h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
        <div className="text-[12.5px] leading-relaxed text-neutral-600 dark:text-neutral-300">
          {t("dialogs.deleteWorktree.previewFailed", { error })}
        </div>
      </div>
    );
  }
  // The recovery warning always applies; the unmerged commits (when present)
  // are the "unmerged commits are lost" emphasis, surfaced bold on one line (the
  // full list view is the confirm dialog).
  const unmerged = state.branch.unmergedCommits;
  const ahead = unmerged.length
    ? t("dialogs.deleteWorktree.commitsAhead", { commits: unmerged.map(localizePreviewLine).join("; ") })
    : null;
  // Built from the preview's fields, as the remove-worktree confirm does: Rust's
  // own worktree warnings are English only.
  const { branch, headOid, locked, dirty } = state.worktree;
  const warnings = [
    ...state.branch.warnings.map(localizePreviewLine),
    ...buildRemoveWorktreeConfirm({
      name: basename(worktreePath),
      path: worktreePath,
      branch,
      head: headOid,
      locked,
      dirty,
    }).warnings.map(resolveText),
  ];
  return (
    <div className="flex items-start gap-2.5 bg-amber-500/[0.08] px-3 py-2.5 dark:bg-amber-400/[0.07]">
      <WarningIcon className="mt-px h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <div className="text-pretty text-[12.5px] leading-relaxed text-neutral-600 dark:text-neutral-300">
        {ahead && (
          <span className="font-semibold text-neutral-800 dark:text-neutral-100">{ahead} </span>
        )}
        {warnings.join(" ")}
      </div>
    </div>
  );
}
