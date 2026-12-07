// The worktree branch hand-off modal (GL-74): one dialog that carries the whole
// flow — pick a destination workspace and confirm, watch the live step
// checklist while the move runs, then read the success (or failure) message.
// Closing it mid-run is safe: the move keeps going and its result lands as a
// toast (see useHandoffRun).

import { useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  DIALOG_LAYER,
  DialogCloseRow,
  LARGE_PRIMARY_BUTTON,
  LARGE_SECONDARY_BUTTON,
  ModalFrame,
} from "@/components/chrome/overlays/dialogs/frame";

import { cn } from "@/lib/cn";
import {
  carriedLine,
  handoffDestinationOptions,
  worktreeLeaf,
} from "@/lib/worktreeHandoff";
import { useRepo } from "@/store/repo";
import { useUi, type HandoffRequest } from "@/store/ui";
import { OutcomeBadge, StepRow } from "@/components/chrome/overlays/progress";
import { handoffStepLabels, handoffStepStatus } from "./steps";
import { useHandoffRun } from "./useHandoffRun";
import { Select } from "@/components/ui/Select";

/** The branch-between-workspaces glyph shown in the dialog's badge. */
function HandoffMarkIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M17 3l4 4-4 4" />
      <path d="M21 7H7" />
      <path d="M7 21l-4-4 4-4" />
      <path d="M3 17h14" />
    </svg>
  );
}

export function HandoffDialog() {
  const handoff = useUi((s) => s.handoff);
  if (!handoff) return null;
  // Keyed so reopening (a different branch, source, or preset destination)
  // always starts a fresh flow instead of keeping stale useState picks.
  return (
    <HandoffDialogBody
      key={`${handoff.branch}@${handoff.sourcePath}@${handoff.destPath ?? ""}`}
      req={handoff}
    />
  );
}

function HandoffDialogBody({ req }: { req: HandoffRequest }) {
  const { t } = useTranslation("graph");
  const closeHandoff = useUi((s) => s.closeHandoff);
  const worktrees = useRepo((s) => s.worktrees);
  const options = useMemo(
    () => handoffDestinationOptions(worktrees, req.sourcePath),
    [worktrees, req.sourcePath],
  );
  // The user's raw pick. A live worktree refresh (FS watcher) can drop it from
  // `options` while the dialog is still on the configure screen, so it is not
  // necessarily a valid destination — read `selectedDest` (below), never this,
  // for anything that acts on the choice. A caller-preselected destination
  // (`destPath` — e.g. "Check out here" targeting the open worktree) seeds the
  // pick; `selectedDest` validates it against the live options like any pick.
  const [preferredDest, setPreferredDest] = useState(req.destPath ?? options[0]?.value ?? "");
  // Derive the in-range value during render rather than snapping the raw state
  // in an effect: the user's explicit pick is preserved, so if the worktree
  // reappears before they submit it is honored again instead of being silently
  // overwritten.
  const selectedDest = options.some((o) => o.value === preferredDest)
    ? preferredDest
    : options[0]?.value ?? "";
  // The checklist and destination name are captured when the run starts so the
  // mid-run repo refresh (which re-labels the destination with the handed-off
  // branch) can't rewrite the rows or the success title.
  const [stepLabels, setStepLabels] = useState<string[]>([]);
  const [destName, setDestName] = useState("");
  const { phase, reached, message, start } = useHandoffRun(req);
  const handoffRunning = useUi((s) => s.handoffRunning);

  const sourceName = worktreeLeaf(req.sourcePath);
  const destOption = options.find((o) => o.value === selectedDest);
  const destLabel = destOption?.label ?? (selectedDest ? worktreeLeaf(selectedDest) : "");


  // The done screen's Close button takes focus itself (autoFocus).
  const closeRef = useRef<HTMLButtonElement>(null);

  const submit = () => {
    if (!selectedDest) return;
    setStepLabels(handoffStepLabels(req.branch, destLabel));
    setDestName(destLabel);
    start(selectedDest);
  };

  // The badge tracks the outcome (Codex-style): neutral hand-off mark
  // while configuring/running, green check on success, rose on failure.
  const badge = (
    <OutcomeBadge
      tone={phase === "done" ? "success" : phase === "error" ? "failure" : "neutral"}
      icon={<HandoffMarkIcon className="h-5 w-5" />}
    />
  );

  return (
    <ModalFrame
      z={DIALOG_LAYER.Top}
      label={t("dialogs.handoff.ariaLabel", { branch: req.branch })}
      // Mid-run a stray backdrop click shouldn't drop the progress view; the
      // explicit close button (and Escape) still work.
      backdropDismiss={phase !== "running"}
      panelClassName="w-[440px]"
      onDismiss={closeHandoff}
    >
      <DialogCloseRow closeRef={closeRef} onClose={closeHandoff} badge={badge} />

      {phase === "configure" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.handoff.configureTitle")}
          </div>
          <div className="mt-2 text-[12.5px] leading-relaxed text-neutral-400">
            <Trans
              t={t}
              i18nKey="dialogs.handoff.configureDescription"
              values={{ branch: req.branch, source: sourceName }}
              components={{
                branch: (
                  <span className="rounded-md bg-black/[0.05] px-1.5 py-0.5 font-mono text-[11.5px] text-neutral-700 dark:bg-white/[0.07] dark:text-neutral-200" />
                ),
                from: <span className="font-semibold text-neutral-600 dark:text-neutral-300" />,
              }}
            />
          </div>
          <div className="mt-4 flex items-center gap-2 text-[12.5px] text-neutral-500 dark:text-neutral-400">
            <span className="shrink-0">{t("dialogs.handoff.destinationLabel")}</span>
            <Select
              wrapperClassName="min-w-0 flex-1"
              value={selectedDest}
              onChange={(e) => setPreferredDest(e.target.value)}
              aria-label={t("dialogs.handoff.destinationAriaLabel")}
              className="w-full truncate rounded-md border border-black/10 bg-white pl-1.5 py-1 text-[12.5px] font-medium text-neutral-700 focus:border-[color:var(--accent)] dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-200"
            >
              {options.map((o) => (
                <option key={o.value} value={o.value} className="dark:bg-neutral-800">
                  {o.label}
                </option>
              ))}
            </Select>
          </div>
          {destOption && (
            <div className="mt-1.5 truncate text-right font-mono text-[10.5px] text-neutral-400">
              {destOption.hint}
            </div>
          )}
          <div className="mt-3 text-[12px] leading-relaxed text-neutral-400">
            {carriedLine(req.sourceChanges)}
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={!selectedDest || handoffRunning}
            className={cn(LARGE_PRIMARY_BUTTON, "mt-5 w-full")}
          >
            {t("dialogs.handoff.submit")}
          </button>
          {handoffRunning && (
            <div className="mt-2.5 text-center text-[11.5px] text-neutral-400">
              {t("dialogs.handoff.anotherRunning")}
            </div>
          )}
        </>
      )}

      {phase === "running" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.handoff.runningTitle", { branch: req.branch })}
          </div>
          <div className="mt-2 text-[12.5px] leading-relaxed text-neutral-400">
            {t("dialogs.handoff.runningHint")}
          </div>
          <div className="mt-5 flex flex-col gap-3.5 pb-1">
            {stepLabels.map((label, i) => (
              <StepRow key={label} label={label} status={handoffStepStatus(i, reached, false)} />
            ))}
          </div>
        </>
      )}

      {phase === "done" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.handoff.doneTitle", { destination: destName || t("dialogs.handoff.defaultDestination") })}
          </div>
          {/* The backend message is the authoritative outcome — it also covers
              the kept-stash / carry-conflict endings, so show it verbatim. */}
          <div className="mt-2 pb-1 text-[12.5px] leading-relaxed text-neutral-400">{message}</div>
          <button
            type="button"
            autoFocus
            onClick={closeHandoff}
            className={cn(LARGE_SECONDARY_BUTTON, "mt-5 w-full")}
          >
            {t("dialogs.common.close")}
          </button>
        </>
      )}

      {phase === "error" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.handoff.errorTitle")}
          </div>
          <div className="mt-2 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-neutral-400">
            {message}
          </div>
          <button
            type="button"
            autoFocus
            onClick={closeHandoff}
            className={cn(LARGE_SECONDARY_BUTTON, "mt-5 w-full")}
          >
            {t("dialogs.common.close")}
          </button>
        </>
      )}
    </ModalFrame>
  );
}
