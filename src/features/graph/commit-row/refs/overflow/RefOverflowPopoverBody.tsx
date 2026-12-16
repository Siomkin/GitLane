import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { PopoverHeader, PopoverTitle } from "@/components/ui/popover";
import type { DetachedWorktreeAt } from "@/features/graph/commit-row/useDetachedWorktrees";
import { groupClusterSections, type ClusterItem } from "@/features/graph/commit-row/refs/refClusterModel";
import { DetachedHeadPill } from "@/features/graph/commit-row/refs/pills/DetachedHeadPill";
import { WorktreePill } from "@/features/graph/commit-row/refs/pills/WorktreePill";
import { RefOverflowItems } from "./RefOverflowItems";
import { RefOverflowSection } from "./RefOverflowSection";

export interface OverflowClusterModel {
  commitId: string;
  currentBranch: string | null;
  isDetachedHead: boolean;
  items: readonly ClusterItem[];
  detachedWorktrees: readonly DetachedWorktreeAt[];
  overflowCount: number;
  totalCount: number;
}

/** Deferred popover body: mounted by Base UI's Portal only while the popover is
 * open (and during its closing transition), so closed rows perform zero section
 * grouping and allocate no popover pill elements. */
export function RefOverflowPopoverBody({
  cluster,
  expandedBase,
  onToggleGroup,
}: {
  cluster: OverflowClusterModel;
  expandedBase: string | null;
  onToggleGroup: (base: string) => void;
}) {
  const { t } = useTranslation("graph");
  const { isDetachedHead, items, detachedWorktrees, currentBranch, commitId, totalCount } = cluster;
  const sections = useMemo(
    () => groupClusterSections({ isDetachedHead, items, detachedWorktrees }),
    [isDetachedHead, items, detachedWorktrees],
  );
  const hasBranches = sections.hasDetachedHead || sections.branches.length > 0;
  const hasTags = sections.tags.length > 0;
  const hasWorktrees = sections.worktrees.length > 0;

  return (
    <>
      <PopoverHeader className="mb-2 flex-row items-center justify-between gap-2 border-b border-[var(--sep)] pb-2">
        <PopoverTitle className="text-[11px] font-semibold tracking-tight text-[var(--text)]">
          {t("rows.refOverflow.allRefs")}
        </PopoverTitle>
        <span className="inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full border border-[var(--chipBd)] bg-[var(--chip)] px-1.5 font-mono text-[10px] font-medium text-[var(--text3)]">
          {totalCount}
        </span>
      </PopoverHeader>
      <div
        data-testid="ref-overflow-popover-body"
        className="-m-1 flex max-h-[260px] flex-col gap-3 overflow-y-auto p-1"
      >
        {hasBranches && (
          <RefOverflowSection heading={t("rows.refOverflow.branches")}>
            {sections.hasDetachedHead && <DetachedHeadPill />}
            <RefOverflowItems
              items={sections.branches}
              currentBranch={currentBranch}
              commitId={commitId}
              expandedBase={expandedBase}
              onToggleGroup={onToggleGroup}
            />
          </RefOverflowSection>
        )}
        {hasTags && (
          <RefOverflowSection heading={t("rows.refOverflow.tags")}>
            <RefOverflowItems
              items={sections.tags}
              currentBranch={currentBranch}
              commitId={commitId}
              expandedBase={expandedBase}
              onToggleGroup={onToggleGroup}
            />
          </RefOverflowSection>
        )}
        {hasWorktrees && (
          <RefOverflowSection heading={t("rows.refOverflow.worktrees")}>
            {sections.worktrees.map((wt) => (
              <WorktreePill key={wt.path} wt={wt} />
            ))}
          </RefOverflowSection>
        )}
      </div>
    </>
  );
}
