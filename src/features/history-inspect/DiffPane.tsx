import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { FileDiff } from "@/lib/api";
import { VirtualUnifiedDiffBody } from "@/features/review/VirtualUnifiedDiffBody";
import {
  DiffHunkNavButtons,
  diffNavigationTargets,
  resolveFocusTarget,
  useHunkNavigation,
} from "@/features/review/diff-hunk-nav";
import { BinaryDiff } from "@/features/review/BinaryDiff";
import { DiffTruncatedNotice } from "@/features/review/DiffBody";
import { emptyDiffNotice } from "@/features/review/diffRows";
import { EmptyDiff } from "@/features/review/EmptyDiff";
import { Skeleton } from "@/components/ui/Skeleton";
import type { ContextSource } from "@/features/review/useContextExpand";
import { useRepo } from "@/store/repo";
import { ChangeSource } from "@/store/repoTypes";
import { useUi } from "@/store/ui";

/** Shared diff pane for the file-history and compare views: a loading skeleton,
 * error/empty/binary states, then the unified diff with a "show full" affordance
 * when the backend capped it. The two views differ only in which store slice
 * feeds these props (selected revision vs selected compare file). */
export function DiffPane({
  loading,
  diff,
  error,
  emptyLabel,
  onShowFull,
  contextSource = ChangeSource.Commit,
  landingKey,
}: {
  loading: boolean;
  diff: FileDiff | null;
  error: string | null;
  /** Shown when nothing is selected yet (and there's no error). */
  emptyLabel: string;
  /** Re-fetch the full (uncapped) diff; omit when no selection can drive it. */
  onShowFull?: () => void;
  /** Side to read hidden context lines and image previews from (`"unstaged"` for working-tree compare). */
  contextSource?: ContextSource;
  /** Identity of the caller's selection; the pane lands on the first change when
   * it (or the display mode) changes. Omitted, every new `diff` lands. */
  landingKey?: string;
}) {
  const { t } = useTranslation("review");
  const diffWholeFile = useUi((s) => s.diffWholeFile);
  const diffWhitespace = useUi((s) => s.diffWhitespace);
  const repoPath = useRepo((s) => s.summary?.path ?? null);
  const navTargets = useMemo(() => diffNavigationTargets(diff), [diff]);
  const hunkNav = useHunkNavigation(
    landingKey === undefined
      ? diff
      : [repoPath, landingKey, diffWholeFile, diffWhitespace].join("\0"),
    navTargets.length,
    !loading && navTargets.length > 0,
    { landOnFirst: true },
  );
  const hunkFocus = resolveFocusTarget(navTargets, hunkNav.index, hunkNav.requestId);
  if (loading) {
    return (
      <div className="space-y-1.5 p-3.5">
        {[60, 80, 50, 70, 90, 40, 75, 55, 85, 65].map((w, i) => (
          <Skeleton key={i} className="h-[18px]" style={{ width: `${w}%` }} />
        ))}
      </div>
    );
  }
  if (!diff) {
    if (error) {
      return (
        <div className="grid h-full place-content-center px-6 text-center text-sm text-rose-500">{error}</div>
      );
    }
    return <div className="grid h-full place-content-center text-sm text-neutral-400">{emptyLabel}</div>;
  }
  if (diff.binary) {
    return <BinaryDiff diff={diff} className="h-full overflow-auto" contextSource={contextSource} />;
  }
  if (diff.hunks.length === 0 && !diff.truncated) {
    return <EmptyDiff title={emptyDiffNotice(diff.status, diff.whitespaceOnly)} />;
  }
  const showingWhole = Boolean(diff.wholeFile);
  const wholeFileTooLong =
    diffWholeFile && !diff.wholeFile && !diff.binary && diff.status !== "U" && diff.hunks.length > 0;
  // The diff scrolls inside its own windowed list, so the notice stays pinned
  // below it as a sibling rather than scrolling away at the end of the rows.
  return (
    <div className="flex h-full min-h-0 flex-col">
      {navTargets.length > 0 && (
        <div
          role="toolbar"
          aria-label={t("differenceNav.aria")}
          className="flex h-8 flex-none items-center gap-1 border-b border-black/5 px-3 text-[12px] text-neutral-500 dark:border-white/5 dark:text-neutral-400"
        >
          <DiffHunkNavButtons
            onStep={hunkNav.step}
            position={{ current: hunkNav.index, total: navTargets.length }}
          />
        </div>
      )}
      {wholeFileTooLong && (
        <div className="flex h-8 flex-none items-center border-b border-black/5 px-4 text-[12px] text-neutral-500 dark:border-white/5 dark:text-neutral-400">
          {t("diff.wholeFileTooLargeNotice")}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {diff.hunks.length === 0 ? (
          <EmptyDiff title={emptyDiffNotice(diff.status, diff.whitespaceOnly)} />
        ) : (
          <VirtualUnifiedDiffBody
            hunks={diff.hunks}
            file={diff}
            repoPath={repoPath}
            contextSource={contextSource}
            testId="inspect-diff-scroll"
            focus={hunkFocus}
            hideHunkHeaders={showingWhole}
            dimContext={showingWhole}
          />
        )}
      </div>
      {diff.truncated && onShowFull && (
        <DiffTruncatedNotice onShowFull={onShowFull} message={t("diff.cappedForPerformance")} />
      )}
    </div>
  );
}
