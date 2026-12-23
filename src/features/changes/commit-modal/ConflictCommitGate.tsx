// Stands in for the commit composer while a merge, rebase, … is open: the
// operation makes its own commit, from the conflict workspace.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useUi } from "@/store/ui";

export function ConflictCommitGate({ unresolved }: { unresolved: number }) {
  const { t } = useTranslation("changes");
  const resumeConflict = useUi((s) => s.resumeConflict);
  return (
    <div className="flex flex-col gap-2.5 p-3">
      <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-3 py-2 text-[12px] leading-5 text-neutral-600 dark:text-neutral-300">
        <div className="font-semibold text-amber-700 dark:text-amber-300">
          {unresolved > 0 ? t("conflicted.gateTitle", { count: unresolved }) : t("conflicted.gateDoneTitle")}
        </div>
        {t(unresolved > 0 ? "conflicted.gateBody" : "conflicted.gateDoneBody")}
      </div>
      <button
        type="button"
        onClick={() => resumeConflict()}
        className={cn(
          "h-9 rounded-lg bg-[var(--accent)] text-[13px] font-medium text-white hover:brightness-110",
          focusRing,
        )}
      >
        {t(unresolved > 0 ? "conflicted.gateResume" : "conflicted.gateFinish")}
      </button>
    </div>
  );
}
