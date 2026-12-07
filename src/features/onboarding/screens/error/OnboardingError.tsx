import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { buildAuthRecovery } from "@/features/onboarding/authRecovery";
import type { OnboardingApi } from "@/features/onboarding/flows/useOnboarding";
import { RetryIcon, XCircle } from "@/features/onboarding/icons";
import { AuthRecoveryPanel } from "./AuthRecoveryPanel";
import { WarningIcon } from "@/components/ui/icons";

/** The clone-failed screen. Renders the classified copy (exists / auth /
 * denied / unreachable / canceled / generic): a fail uses the red warning
 * triangle, a cancel the neutral crossed circle, and the git `fatal:` line is
 * shown verbatim in a terminal block. Recoverable kinds (auth/denied) embed
 * the recovery panel; its inputs bind to the clone flow's state, so the
 * screen's single bottom Retry reruns the clone with whatever was entered. */
export const OnboardingError = ({ ob }: { ob: OnboardingApi }) => {
  const { t } = useTranslation("onboarding");
  const error = ob.cloneRecovery.error;
  const recovery = useMemo(
    () => (error?.recoverable ? buildAuthRecovery(ob.cloneForm.url) : null),
    [error?.recoverable, ob.cloneForm.url],
  );
  if (!error) return null;

  return (
    <div className="flex min-h-full items-center justify-center px-8 py-10">
      {/* The recovery panel needs elbow room for its two-column inputs, so
          recoverable errors get a wider column than the plain message states. */}
      <div className={`w-full text-center ${error.recoverable ? "max-w-[620px]" : "max-w-[520px]"}`}>
        <div
          className={`mx-auto mb-6 grid h-14 w-14 place-items-center rounded-2xl ${
            error.fail ? "bg-red-500/15" : "bg-neutral-500/15"
          }`}
        >
          <span
            className={error.fail ? "text-red-500" : "text-neutral-400 dark:text-neutral-500"}
          >
            {error.fail ? (
              <WarningIcon strokeWidth={1.8} className="h-7 w-7" />
            ) : (
              <XCircle className="h-7 w-7" />
            )}
          </span>
        </div>
        <div className="text-[18px] font-semibold text-neutral-900 dark:text-neutral-50">
          {error.title}
        </div>
        <div className="mt-2 text-[14px] leading-relaxed text-neutral-500 dark:text-neutral-400">
          {error.message}
        </div>

        {recovery && <AuthRecoveryPanel ob={ob} recovery={recovery} />}

        {error.cmd && (
          <div
            className={`mx-auto mt-5 overflow-x-auto rounded-xl border border-white/10 bg-neutral-900 px-4 py-3 text-left font-mono text-[12px] text-neutral-300 dark:bg-black/40 ${
              error.recoverable ? "" : "max-w-[440px]"
            }`}
          >
            <span className="select-none text-neutral-500">$ </span>
            {error.cmd}
          </div>
        )}

        <div className="mt-7 flex items-center justify-center gap-2.5">
          <button type="button"
            onClick={ob.goHome}
            className="h-10 rounded-xl border border-black/10 px-4 text-[13.5px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5"
          >
            {t("actions.backToStart")}
          </button>
          <button type="button"
            onClick={ob.cloneRecovery.retry}
            className="flex h-10 items-center gap-2 rounded-xl bg-[color:var(--accent)] px-5 text-[13.5px] font-semibold text-white shadow-sm hover:brightness-110"
          >
            <RetryIcon className="h-4 w-4" />
            {error.retryLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
