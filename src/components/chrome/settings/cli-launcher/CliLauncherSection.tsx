// Settings → AI Agents "Command Line Tool" section: displays live install
// state of the `gitlane` CLI launcher, Install / Update / Uninstall actions,
// and a copyable PATH export hint (or Windows Repair PATH prompt) when needed.

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useCopyFeedback } from "@/hooks/useCopyFeedback";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { isTauri, isWindows } from "@/lib/platform";
import {
  CLI_LAUNCHER_CHANGED,
  CLI_LAUNCHER_STATE,
  cliLauncherChangedEventSchema,
  listenTyped,
  type CliLauncherState,
} from "@/lib/api";
import { useCliLauncher } from "@/store/cliLauncher";

const BADGE_CLS: Record<CliLauncherState, string> = {
  installed:
    "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  notInstalled:
    "bg-black/[0.06] text-neutral-600 dark:bg-white/10 dark:text-neutral-300",
  needsUpdate:
    "bg-amber-500/15 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  conflict:
    "bg-rose-500/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
};

const PRIMARY_BTN_CLS = cn(
  "inline-flex h-8 items-center justify-center rounded-lg bg-[var(--accent)] px-3 text-[12px] font-medium text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50",
  focusRing,
);

const SECONDARY_BTN_CLS = cn(
  "inline-flex h-8 items-center justify-center rounded-lg border border-black/10 bg-black/[0.03] px-3 text-[12px] font-medium text-neutral-700 transition hover:bg-black/[0.06] disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-neutral-200 dark:hover:bg-white/10",
  focusRing,
);

export function CliLauncherSection() {
  const { t } = useTranslation("settings");
  const status = useCliLauncher((s) => s.status);
  const loading = useCliLauncher((s) => s.loading);
  const busy = useCliLauncher((s) => s.busy);
  const error = useCliLauncher((s) => s.error);
  const load = useCliLauncher((s) => s.load);
  const install = useCliLauncher((s) => s.install);
  const uninstall = useCliLauncher((s) => s.uninstall);
  const applyStatus = useCliLauncher((s) => s.applyStatus);
  const hintCopy = useCopyFeedback();

  useEffect(() => {
    if (!isTauri) return;
    void load();
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listenTyped(
      CLI_LAUNCHER_CHANGED,
      cliLauncherChangedEventSchema,
      (event) => {
        if (!disposed) applyStatus(event.status, event.ok);
      },
    ).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [applyStatus, load]);

  if (!isTauri) return null;

  const command = status?.command ?? "gitlane";
  const state = status?.state ?? null;
  const pathHint = status?.pathHint;
  const showPathHint =
    status?.state === CLI_LAUNCHER_STATE.Installed && !status.onPath && Boolean(pathHint);
  const showRepairPath =
    isWindows &&
    status?.state === CLI_LAUNCHER_STATE.Installed &&
    !status.onPath &&
    !pathHint;

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[10.5px] font-semibold tracking-[0.07em] text-neutral-400 dark:text-neutral-500">
        {t("general.cliLauncher.section")}
      </span>
      <div className="rounded-lg border border-black/[0.07] bg-white p-3 dark:border-white/[0.07] dark:bg-[var(--bg)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
                {t("general.cliLauncher.title", { command })}
              </span>
              {state && (
                <span
                  data-testid="cli-launcher-badge"
                  className={cn(
                    "inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                    BADGE_CLS[state],
                  )}
                >
                  {t(`general.cliLauncher.states.${state}`)}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[11.5px] text-neutral-400">
              {t("general.cliLauncher.description", { command })}
            </div>
          </div>

          <div className="flex flex-none items-center gap-1.5">
            {state === CLI_LAUNCHER_STATE.NotInstalled && (
              <button
                type="button"
                disabled={busy || loading}
                onClick={() => void install()}
                className={PRIMARY_BTN_CLS}
              >
                {t("general.cliLauncher.actions.install")}
              </button>
            )}
            {state === CLI_LAUNCHER_STATE.NeedsUpdate && (
              <>
                <button
                  type="button"
                  disabled={busy || loading}
                  onClick={() => void install()}
                  className={PRIMARY_BTN_CLS}
                >
                  {t("general.cliLauncher.actions.update")}
                </button>
                <button
                  type="button"
                  disabled={busy || loading}
                  onClick={() => void uninstall()}
                  className={SECONDARY_BTN_CLS}
                >
                  {t("general.cliLauncher.actions.uninstall")}
                </button>
              </>
            )}
            {state === CLI_LAUNCHER_STATE.Installed && (
              <>
                {showRepairPath && (
                  <button
                    type="button"
                    disabled={busy || loading}
                    onClick={() => void install()}
                    className={PRIMARY_BTN_CLS}
                  >
                    {t("general.cliLauncher.actions.repair")}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy || loading}
                  onClick={() => void uninstall()}
                  className={SECONDARY_BTN_CLS}
                >
                  {t("general.cliLauncher.actions.uninstall")}
                </button>
              </>
            )}
          </div>
        </div>

        {status && (
          <div
            data-testid="cli-launcher-path"
            className="mt-2.5 truncate rounded-md bg-black/[0.03] px-2 py-1 font-mono text-[11px] text-neutral-600 dark:bg-white/[0.04] dark:text-neutral-300"
            title={status.path}
          >
            {status.path}
          </div>
        )}

        {state === CLI_LAUNCHER_STATE.Conflict && (
          <div className="mt-2 text-[11.5px] text-rose-600 dark:text-rose-400">
            {t("general.cliLauncher.conflictHint", { path: status?.path ?? "" })}
          </div>
        )}

        {showPathHint && pathHint && (
          <div className="mt-2.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-2.5">
            <div className="text-[11.5px] text-amber-800 dark:text-amber-300">
              {t("general.cliLauncher.pathHintLabel")}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <code
                data-testid="cli-launcher-path-hint"
                className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded bg-black/[0.05] px-2 py-1 font-mono text-[11px] text-neutral-800 dark:bg-white/[0.06] dark:text-neutral-100"
              >
                {pathHint}
              </code>
              <button
                type="button"
                onClick={() => void hintCopy.copy(pathHint)}
                className={SECONDARY_BTN_CLS}
              >
                {hintCopy.copied
                  ? t("general.cliLauncher.actions.copied")
                  : t("general.cliLauncher.actions.copy")}
              </button>
            </div>
          </div>
        )}

        {showRepairPath && (
          <div
            data-testid="cli-launcher-repair-hint"
            className="mt-2.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-2.5 text-[11.5px] text-amber-800 dark:text-amber-300"
          >
            {t("general.cliLauncher.repairPathHint")}
          </div>
        )}

        {error && (
          <div role="alert" className="mt-2 text-[11.5px] text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
