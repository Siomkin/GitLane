import { useMemo, useRef } from "react";
import { RefKind, type RefLabel } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useRepo } from "@/store/repo";
import { DEFAULT_INLINE_MAX_VISIBLE } from "@/features/graph/columns/refVisibility";
import type { DetachedWorktreeAt } from "@/features/graph/commit-row/useDetachedWorktrees";
import { buildClusterItems, clusterItemKey } from "./refClusterModel";
import { useRefClusterInteraction } from "./useRefClusterInteraction";
import { ClusterItemPill } from "@/features/graph/commit-row/refs/pills/ClusterItemPill";
import { DetachedHeadPill } from "@/features/graph/commit-row/refs/pills/DetachedHeadPill";
import { WorktreePill } from "@/features/graph/commit-row/refs/pills/WorktreePill";
import {
  RefOverflowPopover,
  type OverflowClusterModel,
} from "@/features/graph/commit-row/refs/overflow/RefOverflowPopover";

export const RefClusterMode = {
  Inline: "inline",
  Column: "column",
} as const;
export type RefClusterMode = (typeof RefClusterMode)[keyof typeof RefClusterMode];

export interface RefClusterProps {
  refs: RefLabel[];
  currentBranch: string | null;
  /** The commit this row renders — used as a tag's checkout/branch target. */
  commitId: string;
  detachedWorktrees?: readonly DetachedWorktreeAt[];
  isDetachedHead?: boolean;
  /** Inline mode caps cluster width at 60% so the commit summary keeps visible
   * space; column mode fills the dedicated Branch / Tag cell. */
  mode?: RefClusterMode;
  /** Maximum badges shown directly on the row when no overflow occurs. */
  maxVisible?: number;
}

export function RefClusterView({
  refs,
  currentBranch,
  commitId,
  detachedWorktrees,
  isDetachedHead,
  mode = RefClusterMode.Inline,
  maxVisible = DEFAULT_INLINE_MAX_VISIBLE,
}: {
  refs: RefLabel[];
  currentBranch: string | null;
  commitId: string;
  detachedWorktrees: readonly DetachedWorktreeAt[];
  isDetachedHead: boolean;
  mode?: RefClusterMode;
  maxVisible?: number;
}) {
  const clusterRef = useRef<HTMLDivElement>(null);
  const hasRemote = refs.some((r) => r.kind === RefKind.Remote);
  const remoteKey = useRepo((s) => (hasRemote ? s.remotes.map((r) => r.name).join("\0") : ""));
  const items = useMemo(
    () => buildClusterItems(refs, currentBranch, remoteKey ? remoteKey.split("\0") : []),
    [refs, currentBranch, remoteKey],
  );

  const {
    partition,
    popoverOpen,
    popoverExpandedBase,
    toggleRowGroup,
    setPopoverOpen,
    togglePopoverGroup,
  } = useRefClusterInteraction({ isDetachedHead, items, detachedWorktrees, maxVisible });

  if (partition.totalCount === 0) return null;

  const overflowModel: OverflowClusterModel = {
    commitId,
    currentBranch,
    isDetachedHead,
    items,
    detachedWorktrees,
    overflowCount: partition.overflowCount,
    totalCount: partition.totalCount,
  };

  const overflowPopover = (partition.overflowCount > 0 || popoverOpen) && (
    <RefOverflowPopover
      cluster={overflowModel}
      open={popoverOpen}
      expandedBase={popoverExpandedBase}
      anchorRef={clusterRef}
      onOpenChange={setPopoverOpen}
      onToggleGroup={togglePopoverGroup}
    />
  );
  return (
    <div
      ref={clusterRef}
      data-testid="ref-cluster"
      className={cn(
        "flex min-w-0 items-center gap-1.5",
        mode === RefClusterMode.Inline
          ? "max-w-[60%] shrink"
          : "max-w-full group-hover/branch:w-max group-hover/branch:max-w-full group-focus-within/branch:w-max group-focus-within/branch:max-w-full",
      )}
    >
      {/* In Branch / Tag mode, render +N at the leading (left) edge so it stays
          stationary at x=8px while truncated pills to its right expand on hover. */}
      {mode === RefClusterMode.Column && overflowPopover}
      {/* `-m-1 p-1` expands the clip box by 4px on all sides without shifting
          layout so 2px focus rings and 3px drag-drop shadows never clip. */}
      <div
        data-testid="ref-cluster-pills"
        className={cn(
          "-m-1 flex min-w-0 shrink items-center gap-1.5 overflow-hidden p-1 [&>span]:min-w-0 [&>span]:max-w-full [&>span]:shrink",
          mode === RefClusterMode.Column &&
            "group-hover/branch:[&>span]:max-w-[min(460px,55vw)] group-hover/branch:[&>span]:shadow-md group-focus-within/branch:[&>span]:max-w-[min(460px,55vw)]",
        )}
      >
        {partition.showDetachedHead && <DetachedHeadPill />}
        {partition.visibleItems.map((it) => (
          <ClusterItemPill
            key={clusterItemKey(it)}
            item={it}
            currentBranch={currentBranch}
            commitId={commitId}
            expandedBase={partition.inlineExpandedBase}
            onToggleGroup={toggleRowGroup}
          />
        ))}
        {partition.visibleWorktrees.map((wt) => (
          <WorktreePill key={wt.path} wt={wt} />
        ))}
      </div>
      {mode === RefClusterMode.Inline && overflowPopover}
    </div>
  );
}
