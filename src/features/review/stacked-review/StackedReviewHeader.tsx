import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { BackToGraphButton } from "@/components/ui/BackToGraphButton";
import { SparkleIcon } from "@/components/ui/icons";
import { ToolbarOverflow } from "@/components/ui/ToolbarOverflow";
import { ChangeTypeCounts } from "@/features/changes/ChangeTypeCounts";
import { useElementWidth } from "@/hooks/useElementWidth";
import type { ChangeSummary } from "@/lib/changeSummary";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { DiffWhitespaceSelect } from "@/features/review/header/controls/DiffWhitespaceSelect";
import { DiffHunkNavButtons } from "@/features/review/diff-hunk-nav";

/** Width thresholds (px) for progressively compacting the stacked review header. */
const STACKED_HEADER_BREAKPOINTS = {
  compactToolbar: 720,
  hideCounts: 480,
} as const;

export function StackedReviewHeader({
  title,
  summary,
  onAiActions,
  onBack,
  onStepDifference,
  differenceNavDisabled,
}: {
  title: string;
  summary: ChangeSummary;
  onAiActions: () => void;
  onBack: () => void;
  onStepDifference?: (step: 1 | -1) => void;
  differenceNavDisabled?: boolean;
}) {
  const { t } = useTranslation("review");
  const headerRef = useRef<HTMLDivElement>(null);
  const headerWidth = useElementWidth(headerRef);
  const showCounts = headerWidth === 0 || headerWidth >= STACKED_HEADER_BREAKPOINTS.hideCounts;
  const compactToolbar =
    headerWidth > 0 && headerWidth < STACKED_HEADER_BREAKPOINTS.compactToolbar;

  const aiActionsButton = (fullWidth: boolean, onActivate: () => void) => (
    <button
      type="button"
      className={cn(
        "flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-black/10 px-2.5 text-[12px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
        fullWidth && "w-full",
        focusRing,
      )}
      onClick={onActivate}
    >
      <SparkleIcon className="h-3.5 w-3.5 shrink-0 text-[color:var(--accent)]" />
      {t("stacked.aiActions")}
    </button>
  );

  return (
    <div
      ref={headerRef}
      className="relative flex h-12 flex-none items-center gap-3 border-b border-black/5 px-4 dark:border-white/5"
    >
      <span className="min-w-0 truncate text-[14px] font-semibold text-neutral-800 dark:text-neutral-100">
        {title}
      </span>
      {showCounts && <ChangeTypeCounts summary={summary} className="flex-none" />}
      <div className="ml-auto flex flex-none items-center gap-2">
        {onStepDifference && (
          <DiffHunkNavButtons onStep={onStepDifference} disabled={differenceNavDisabled} />
        )}
        {compactToolbar ? (
          <ToolbarOverflow label={t("header.moreActions")} size="md" className="space-y-2.5">
            {(close) => (
              <>
                <DiffWhitespaceSelect size="sm" wrapperClassName="w-full" className="w-full" />
                {aiActionsButton(true, () => {
                  close();
                  onAiActions();
                })}
              </>
            )}
          </ToolbarOverflow>
        ) : (
          <>
            <DiffWhitespaceSelect size="md" />
            {aiActionsButton(false, onAiActions)}
          </>
        )}
        <BackToGraphButton
          label={t("header.graph")}
          title={t("header.graphTitle")}
          compact={compactToolbar}
          size="md"
          onClick={onBack}
        />
      </div>
    </div>
  );
}
