// Compact inline fold bar rendered between hunks (and at file edges) in
// `Changes` mode to expand hidden unchanged lines on demand.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import {
  gapActions,
  type ContextGap,
  type ExpandDirection,
  type GapExpansion,
} from "./contextExpand";

export function ContextFoldRow({
  gap,
  expansion,
  loading = false,
  unavailable = false,
  onExpand,
}: {
  gap: ContextGap;
  expansion?: GapExpansion;
  loading?: boolean;
  unavailable?: boolean;
  onExpand: (gap: ContextGap, direction: ExpandDirection) => void;
}) {
  const { t } = useTranslation("review");
  const model = gapActions(gap, expansion);
  if (model.kind === "none") return null;

  return (
    <div
      data-testid={`context-fold-${gap.id}`}
      className="flex h-7 items-center gap-2 border-y border-black/5 bg-neutral-50/90 px-3 text-[11.5px] text-neutral-500 dark:border-white/5 dark:bg-neutral-900/50 dark:text-neutral-400"
    >
      {unavailable ? (
        <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
          {t("diff.contextExpandUnavailable")}
        </span>
      ) : (
        <div className="flex items-center gap-1.5">
          {model.kind === "all" ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => onExpand(gap, "all")}
              className={foldButton}
            >
              {loading ? t("diff.loading") : t("diff.showAll")}
            </button>
          ) : (
            <>
              {model.canDown && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => onExpand(gap, "down")}
                  className={foldButton}
                >
                  {loading ? t("diff.loading") : t("diff.showDown", { count: model.step })}
                </button>
              )}
              {model.canUp && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => onExpand(gap, "up")}
                  className={foldButton}
                >
                  {loading ? t("diff.loading") : t("diff.showUp", { count: model.step })}
                </button>
              )}
            </>
          )}
        </div>
      )}
      <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
        {t("diff.hiddenLines", { count: model.remaining })}
      </span>
    </div>
  );
}

const foldButton = cn(
  "h-5 rounded px-2 font-medium text-neutral-600 hover:bg-black/5 hover:text-neutral-900 disabled:cursor-wait disabled:opacity-50 dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-neutral-100",
  focusRing,
);
