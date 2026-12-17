// Run state machine for the squash-commits dialog: configure → running (rows
// ticked by the store action's step callback) → done/error. Closable mid-run —
// the squash keeps going; a failure then toasts, routine success stays silent
// (the graph already updates). Same scaffold as useDeleteBranchRun.

import { useState } from "react";
import { i18n } from "@/lib/i18n";
import { useStepRun } from "@/hooks/useStepRun";
import { useRepo } from "@/store/repo";
import { friendlyRepoError, useUi, type SquashRequest } from "@/store/ui";

export type SquashPhase = "configure" | "running" | "done" | "error";

export interface SquashRun {
  phase: SquashPhase;
  /** Checklist rows for this run (squash → refresh graph). */
  rows: string[];
  /** Furthest row reached. */
  reached: number;
  /** Row that failed (error phase only). */
  failedAt: number | null;
  /** Success text (done) or readable failure (error). */
  message: string;
  /** Start the squash with the trimmed commit message. No-op while running. */
  start: (message: string) => void;
}

export function squashRows(req: SquashRequest): string[] {
  const count = req.shas.length;
  const rewriteRow = req.target
    ? i18n.t("graph:dialogs.squash.stepSquashOnBranch", { count, branch: req.target.branch })
    : req.atTip
      ? i18n.t("graph:dialogs.squash.stepSquashCommits", { count })
      : i18n.t("graph:dialogs.squash.stepRewriteCommits", { count });
  return [rewriteRow, i18n.t("graph:dialogs.squash.stepRefreshGraph")];
}

export function useSquashRun(req: SquashRequest): SquashRun {
  const [phase, setPhase] = useState<SquashPhase>("configure");
  const [rows, setRows] = useState<string[]>(() => squashRows(req));
  const [reached, setReached] = useState(0);
  const [failedAt, setFailedAt] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const { mounted, start: startRun } = useStepRun();

  const start = (commitMessage: string) => {
    const trimmed = commitMessage.trim();
    if (!trimmed) return;
    // The store latch blocks a reopened dialog while a closed one's squash runs.
    if (useUi.getState().squashRunning) return;
    const runRows = squashRows(req);
    // Mirrors `reached` for the catch block, which closes over a stale render.
    let at = 0;
    const advance = (row: number) => {
      at = Math.max(at, row);
      if (mounted.current) setReached(at);
    };
    const started = startRun(async () => {
      try {
        const { message: outcome, refreshed } = await useRepo
          .getState()
          .squashSelection(req.shas, trimmed, req.target, () => advance(1));
        if (!refreshed) {
          const refreshError = i18n.t("graph:dialogs.squash.refreshFailedDetail");
          if (!mounted.current) {
            useUi.getState().showToast(refreshError, "error");
            return;
          }
          setReached(1);
          setFailedAt(1);
          setMessage(refreshError);
          setPhase("error");
          return;
        }
        if (!mounted.current) return;
        setReached(runRows.length);
        setMessage(outcome);
        setPhase("done");
      } catch (e) {
        if (!mounted.current) {
          useUi.getState().showToast(e, "error");
          return;
        }
        setFailedAt(at);
        setMessage(friendlyRepoError(e));
        setPhase("error");
      } finally {
        useUi.getState().setSquashRunning(false);
      }
    });
    if (!started) return;
    useUi.getState().setSquashRunning(true);
    setRows(runRows);
    setReached(0);
    setFailedAt(null);
    setPhase("running");
  };

  return { phase, rows, reached, failedAt, message, start };
}
