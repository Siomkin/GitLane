import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import type { PrSummary } from "@/lib/prs";
import { focusRing } from "@/lib/ui";
import { ExternalLinkIcon } from "@/components/ui/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CheckIcon, checkMotionClass, checkToneClass } from "@/features/pull-requests/checks-tab/CheckIcon";
import {
  checkStatusLabel,
  checkSummary,
  countChecks,
} from "@/features/pull-requests/checks-tab/prChecks";
import { useOpenPrOnForge } from "@/features/pull-requests/prForgeOpen";
import { usePulls } from "@/store/pulls";

const CHECKS_REFRESH_MS = 60_000;

/** The current branch's PR checks: a status dot that opens the counts. Grey, with
 * the reason in its popover, without a current result. */
export const PrChecksIndicator = ({
  pr,
  onOpen,
  onOpenChecks,
}: {
  pr: Pick<PrSummary, "num" | "url">;
  /** Lets the toolbar dismiss the branch navigator. */
  onOpen: () => void;
  onOpenChecks: () => void;
}) => {
  const { t } = useTranslation("pulls");
  const { num } = pr;
  const checks = usePulls((s) => s.prResources.checks.data[num]);
  const error = usePulls((s) => s.prResources.checks.errors[num]);
  const prsFetchedAt = usePulls((s) => s.prsFetchedAt);
  const loadPrChecks = usePulls((s) => s.loadPrChecks);
  const { open: openOnForge, forgeName } = useOpenPrOnForge(pr);
  const [open, setOpen] = useState(false);

  // A list load drops the cached checks of a PR that changed; read them again.
  useEffect(() => {
    void loadPrChecks(num);
  }, [num, prsFetchedAt, loadPrChecks]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.hidden || usePulls.getState().prResources.checks.slots[num]) return;
      void loadPrChecks(num, true);
    }, CHECKS_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [num, loadPrChecks]);

  const counts = countChecks(checks ?? []);
  const { tone, label } = checkSummary(counts);
  // An empty list also covers forges whose checks GitLane does not read, so the
  // copy does not claim the pull request has none.
  const emptyText = checks
    ? t("checks.nothingToShow")
    : error
      ? t("checks.loadFailed")
      : t("checks.loading");
  const result = tone === "none" ? emptyText : label;
  // A failed refresh keeps the last counts, but the dot must not vouch for them.
  const stale = checks && error;
  const dotTone = stale ? "none" : tone;
  const status = stale ? `${result} · ${t("checks.loadFailed")}` : result;
  const rows = [
    { state: "fail", count: counts.failed },
    { state: "pending", count: counts.pending },
    { state: "pass", count: counts.passed },
    { state: "skipped", count: counts.skipped },
  ] as const;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) onOpen();
        setOpen(next);
      }}
    >
      <PopoverTrigger
        title={status}
        aria-label={`${t("tabs.checks")}: ${status}`}
        className={cn("-ml-1.5 grid h-6 w-6 flex-none place-items-center rounded-full", focusRing)}
      >
        <span
          className={cn("h-2 w-2 rounded-full bg-current", checkToneClass[dotTone], checkMotionClass(dotTone))}
        />
      </PopoverTrigger>
      <PopoverContent
        aria-label={t("tabs.checks")}
        positionerClassName="z-50"
        className="w-[240px] rounded-xl border border-black/10 bg-white p-1.5 text-[13px] shadow-[0_18px_44px_-8px_rgba(0,0,0,0.38)] dark:border-white/10 dark:bg-neutral-800"
      >
        <div className="flex h-8 items-center justify-between pl-2.5 pr-1 text-neutral-500 dark:text-neutral-400">
          {t("tabs.checks")}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              openOnForge();
            }}
            title={t("actions.openOnForge", { forge: forgeName })}
            aria-label={t("actions.openOnForge", { forge: forgeName })}
            className={cn(
              "grid h-7 w-7 place-items-center rounded-lg hover:bg-black/5 dark:hover:bg-white/5",
              focusRing,
            )}
          >
            <ExternalLinkIcon className="h-4 w-4" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onOpenChecks();
          }}
          title={t("checks.open")}
          className={cn(
            "block w-full rounded-lg px-2.5 py-1 text-left hover:bg-black/5 dark:hover:bg-white/5",
            focusRing,
          )}
        >
          {rows.map(
            ({ state, count }) =>
              count > 0 && (
                <span key={state} className="flex h-8 items-center gap-2.5">
                  <CheckIcon tone={state} className={cn("h-4 w-4", checkToneClass[state])} />
                  <span className="flex-1 text-neutral-700 first-letter:uppercase dark:text-neutral-200">
                    {checkStatusLabel(state)}
                  </span>
                  <span className="tabular-nums text-neutral-500 dark:text-neutral-400">{count}</span>
                </span>
              ),
          )}
          {tone === "none" && (
            <span className="block py-1 text-neutral-700 dark:text-neutral-200">{emptyText}</span>
          )}
          {stale && (
            <span className="block py-1 text-neutral-700 dark:text-neutral-200">{t("checks.loadFailed")}</span>
          )}
          {error && (
            <span className="line-clamp-3 break-words pb-1 text-[12px] text-neutral-500 dark:text-neutral-400">
              {error}
            </span>
          )}
        </button>
      </PopoverContent>
    </Popover>
  );
};
