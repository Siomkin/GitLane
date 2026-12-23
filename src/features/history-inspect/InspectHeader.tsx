import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ToolbarOverflow } from "@/components/ui/ToolbarOverflow";
import { useElementWidth } from "@/hooks/useElementWidth";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { DiffContextToggle } from "@/features/review/header/controls/DiffContextToggle";
import { DiffWhitespaceSelect } from "@/features/review/header/controls/DiffWhitespaceSelect";

type Mode = "history" | "blame" | "compare";

/** Width thresholds (px) for progressively compacting the inspection header. */
const INSPECT_HEADER_BREAKPOINTS = {
  overflowHistory: 860,
  overflowCompare: 740,
  compactCrumb: 480,
} as const;

/** Shared breadcrumb header for every inspection mode: a "Commits" back crumb,
 * a mode title, the repo-relative path (file modes only) with copy, the
 * History/Blame sub-toggle (file modes only), and a close button. */
export function InspectHeader({
  mode,
  title,
  path,
  isBinary = false,
  onBack,
  onCopyPath,
  onHistory,
  onBlame,
}: {
  mode: Mode;
  title: string;
  path?: string;
  /** Hide text-diff-only controls (`Changes | Full file`) for binary diffs. */
  isBinary?: boolean;
  onBack: () => void;
  onCopyPath?: () => void;
  onHistory?: () => void;
  onBlame?: () => void;
}) {
  const { t } = useTranslation("review");
  const headerRef = useRef<HTMLDivElement>(null);
  const headerWidth = useElementWidth(headerRef);
  const showPath = mode !== "compare" && !!path;
  const showSub = mode === "history" || mode === "blame";
  const compactCrumb = headerWidth > 0 && headerWidth < INSPECT_HEADER_BREAKPOINTS.compactCrumb;
  // History shows Commits + History/Blame + Copy + Close alongside whitespace
  // and context toggles, so it needs a wider inline threshold for translated labels.
  const overflowThreshold = showSub
    ? INSPECT_HEADER_BREAKPOINTS.overflowHistory
    : INSPECT_HEADER_BREAKPOINTS.overflowCompare;
  const overflowDiffControls = mode !== "blame" && headerWidth > 0 && headerWidth < overflowThreshold;

  return (
    <div
      ref={headerRef}
      className="relative flex h-12 shrink-0 items-center gap-2 border-b border-black/5 px-3 dark:border-white/5"
    >
      <button
        type="button"
        onClick={onBack}
        title={t("inspect.commits")}
        aria-label={t("inspect.commits")}
        className={cn(
          "flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg text-[12px] font-medium text-neutral-600 hover:bg-black/5 dark:text-neutral-300 dark:hover:bg-white/5",
          compactCrumb ? "w-8 justify-center px-0" : "gap-1 pl-1.5 pr-2.5",
          focusRing,
        )}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
          <path d="m15 18-6-6 6-6" />
        </svg>
        {!compactCrumb && t("inspect.commits")}
      </button>
      {!compactCrumb && <span className="shrink-0 text-neutral-300 dark:text-neutral-600">/</span>}
      {!compactCrumb &&
        (mode === "compare" ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4 shrink-0 text-neutral-400">
            <path d="M7 7h10M7 7l3-3M7 7l3 3M17 17H7M17 17l-3-3M17 17l-3 3" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4 shrink-0 text-neutral-400">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v4l3 2" />
          </svg>
        ))}
      {(!compactCrumb || !showPath) && (
        <span className="min-w-0 truncate text-[13px] font-semibold">{title}</span>
      )}
      {showPath && (
        <>
          <span title={path} className="min-w-0 truncate font-mono text-[12px] text-neutral-400">
            {path}
          </span>
          <button
            type="button"
            onClick={onCopyPath}
            title={t("inspect.copyPath")}
            aria-label={t("inspect.copyPath")}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-neutral-400 hover:bg-black/5 dark:hover:bg-white/5"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-3.5 w-3.5">
              <rect x="9" y="9" width="11" height="11" rx="2" />
              <path d="M5 15V5a2 2 0 0 1 2-2h10" />
            </svg>
          </button>
        </>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {overflowDiffControls ? (
          <ToolbarOverflow
            label={t("header.moreViewOptions")}
            size="sm"
            edgeInset="sm"
            className="space-y-2.5"
          >
            {!isBinary && <DiffContextToggle fullWidth />}
            <DiffWhitespaceSelect size="sm" wrapperClassName="w-full" className="w-full" />
          </ToolbarOverflow>
        ) : (
          mode !== "blame" && (
            <>
              <DiffWhitespaceSelect size="sm" />
              {!isBinary && <DiffContextToggle />}
            </>
          )
        )}
        {showSub && (
          <div className="flex shrink-0 rounded-lg bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.06]">
            <button type="button" className={subButton(mode === "history")} onClick={onHistory}>
              {t("inspect.history")}
            </button>
            <button type="button" className={subButton(mode === "blame")} onClick={onBlame}>
              {t("inspect.blame")}
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={onBack}
          title={t("inspect.close")}
          aria-label={t("inspect.close")}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-neutral-400 hover:bg-black/5 dark:hover:bg-white/5"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}

const subButton = (active: boolean) =>
  cn(
    "h-6 shrink-0 whitespace-nowrap rounded-md px-2.5",
    focusRing,
    active
      ? "bg-white font-medium text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
      : "text-neutral-500 dark:text-neutral-400",
  );
