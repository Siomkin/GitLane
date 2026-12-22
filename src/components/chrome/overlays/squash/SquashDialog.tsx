// The squash-commits modal: edit the combined commit message, then watch the
// live step checklist (squash commits → refresh graph) while git (and any
// pre-commit / commit-msg hooks) runs; on success it closes itself, on failure
// it explains why. Closing it mid-run is safe — the squash keeps going and a
// failure lands as a toast. Shell and checklist follow DeleteBranchDialog /
// DeleteWorktreeDialog.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { isImeKey } from "@/lib/ime";
import {
  DIALOG_LAYER,
  DialogCancelButton,
  DialogCloseRow,
  DialogFooter,
  DialogPrimaryButton,
  LARGE_SECONDARY_BUTTON,
  ModalFrame,
} from "@/components/chrome/overlays/dialogs/frame";
import { OutcomeBadge, StepList, stepStatus, useCloseWhenDone } from "@/components/chrome/overlays/progress";
import { BranchIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useUi, type SquashRequest } from "@/store/ui";
import { useSquashRun } from "./useSquashRun";

export function SquashDialog() {
  const req = useUi((s) => s.squash);
  if (!req) return null;
  // Keyed so reopening (or a different selection/target) always starts fresh.
  const key = `${req.target?.repoPath ?? ""}:${req.target?.branch ?? ""}:${req.shas.join(",")}`;
  return <SquashDialogBody key={key} req={req} />;
}

function SquashDialogBody({ req }: { req: SquashRequest }) {
  const { t } = useTranslation(["graph", "navigation"]);
  const close = useUi((s) => s.closeSquash);
  const running = useUi((s) => s.squashRunning);
  const { phase, rows, reached, failedAt, message, start } = useSquashRun(req);
  const [value, setValue] = useState(req.defaultMessage);

  // Success needs no reading: show the ticked list briefly, then close.
  const closeRef = useCloseWhenDone(phase === "done", close);

  const count = req.shas.length;
  const branch = req.target?.branch;
  const canSubmit = value.trim() !== "" && !running;

  const submit = () => {
    if (!canSubmit) return;
    start(value);
  };

  const badge = (
    <OutcomeBadge
      tone={phase === "done" ? "success" : phase === "error" ? "failure" : "neutral"}
      icon={<BranchIcon className="h-5 w-5" />}
    />
  );

  const title =
    phase === "configure"
      ? branch
        ? t("navigation:menus.squash.titleOnBranch", { count, branch })
        : t("navigation:menus.squash.title", { count })
      : phase === "running"
        ? branch
          ? t("graph:dialogs.squash.runningTitleOnBranch", { count, branch })
          : t("graph:dialogs.squash.runningTitle", { count })
        : phase === "done"
          ? message || t("graph:dialogs.squash.doneTitle", { count })
          : failedAt !== null && failedAt > 0
            ? t("graph:dialogs.squash.refreshErrorTitle")
            : t("graph:dialogs.squash.errorTitle");

  const description = branch
    ? t("navigation:menus.squash.messageOnBranch", { branch })
    : req.atTip
      ? t("navigation:menus.squash.messageAtTip")
      : t("navigation:menus.squash.messageRewrite");

  const runningHint =
    !branch && req.atTip
      ? t("graph:dialogs.squash.runningHintWithHooks")
      : t("graph:dialogs.squash.canCloseHint");

  return (
    <ModalFrame
      z={DIALOG_LAYER.Top}
      label={title}
      // Mid-run a stray backdrop click shouldn't drop the progress view; the
      // explicit close button (and Escape) still work.
      backdropDismiss={phase !== "running"}
      panelClassName={phase === "configure" ? "w-[min(860px,calc(100vw-56px))]" : "w-[440px]"}
      onDismiss={close}
    >
      <DialogCloseRow closeRef={closeRef} onClose={close} badge={badge} />
      <div className="mt-3 text-[15px] font-semibold text-neutral-800 [overflow-wrap:anywhere] dark:text-neutral-100">
        {title}
      </div>

      {phase === "configure" && (
        <>
          <div className="mt-1.5 text-[12.5px] leading-relaxed text-neutral-400">
            {description}
          </div>
          <textarea
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !isImeKey(e)) submit();
            }}
            placeholder={t("navigation:menus.squash.placeholder")}
            className="mt-4 h-[min(56vh,460px)] min-h-[320px] w-full resize-y rounded-lg border border-black/10 bg-transparent px-3.5 py-3 font-mono text-[13px] leading-relaxed text-neutral-800 outline-none focus:border-[color:var(--accent)] dark:border-white/10 dark:text-neutral-100"
          />
          <DialogFooter>
            <DialogCancelButton onClick={close} />
            <DialogPrimaryButton onClick={submit} disabled={!canSubmit}>
              {t("navigation:menus.squash.confirmLabel")}
            </DialogPrimaryButton>
          </DialogFooter>
          {running && (
            <div className="mt-2.5 text-center text-[11.5px] text-neutral-400">
              {t("graph:dialogs.squash.anotherSquashRunning")}
            </div>
          )}
        </>
      )}

      {phase === "running" && (
        <div className="mt-2 text-[12.5px] leading-relaxed text-neutral-400">
          {runningHint}
        </div>
      )}

      {phase !== "configure" && (
        <StepList
          rows={rows.map((label, i) => {
            const failed = phase === "error" && i === failedAt;
            return {
              label,
              status: failed ? "failed" : stepStatus(i, reached, phase === "done"),
              note: failed ? (
                <div className="max-h-[240px] overflow-auto">{message}</div>
              ) : undefined,
            };
          })}
        />
      )}

      {phase === "error" && (
        <button type="button" autoFocus onClick={close} className={cn(LARGE_SECONDARY_BUTTON, "mt-5 w-full")}>
          {t("graph:dialogs.common.close")}
        </button>
      )}
    </ModalFrame>
  );
}
