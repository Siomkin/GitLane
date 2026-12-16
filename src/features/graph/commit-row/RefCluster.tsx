import { useMemo, useRef } from "react";
import { headStateOf, type RefLabel } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useRepo } from "@/store/repo";
import {
  DEFAULT_INLINE_MAX_VISIBLE,
  buildClusterItems,
  clusterItemKey,
} from "@/features/graph/refCluster";
import { ClusterItemPill } from "./ClusterItemPill";
import { DetachedHeadPill } from "./DetachedHeadPill";
import { RefOverflowPopover, type OverflowClusterModel } from "./RefOverflowPopover";
import { useDetachedWorktreesAt, type DetachedWorktreeAt } from "./useDetachedWorktrees";
import { useRefClusterInteraction } from "./useRefClusterInteraction";
import { WorktreePill } from "./WorktreePill";

export const RefClusterMode = {
  Inline: "inline",
  Column: "column",
} as const;
export type RefClusterMode = (typeof RefClusterMode)[keyof typeof RefClusterMode];

interface RefClusterProps {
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
/** A commit's refs rendered as pills on the row. A local branch and the
 * remote-tracking ref(s) of the same name collapse into one pill; clicking it
 * splits them inline when they fit within `maxVisible`, or opens the overflow
 * popover pre-expanded when they would exceed the row cap. Detached worktrees
 * trail the refs, and a detached HEAD leads with the HEAD pill. */
export function RefCluster({
  refs,
  currentBranch,
  commitId,
  detachedWorktrees,
  isDetachedHead,
  mode = RefClusterMode.Inline,
  maxVisible = DEFAULT_INLINE_MAX_VISIBLE,
}: RefClusterProps) {
  if (detachedWorktrees !== undefined && isDetachedHead !== undefined) {
    return (
      <RefClusterView
        refs={refs}
        currentBranch={currentBranch}
        commitId={commitId}
        detachedWorktrees={detachedWorktrees}
        isDetachedHead={isDetachedHead}
        mode={mode}
        maxVisible={maxVisible}
      />
    );
  }
  return (
    <RefClusterFromStore
      refs={refs}
      currentBranch={currentBranch}
      commitId={commitId}
      detachedWorktrees={detachedWorktrees}
      isDetachedHead={isDetachedHead}
      mode={mode}
      maxVisible={maxVisible}
    />
  );
}

function RefClusterFromStore({
  refs,
  currentBranch,
  commitId,
  detachedWorktrees,
  isDetachedHead,
  mode,
  maxVisible,
}: RefClusterProps) {
  const storeDetachedWorktrees = useDetachedWorktreesAt(commitId);
  const storeIsDetachedHead = useRepo((s) => {
    const head = headStateOf(s.summary);
    return head.kind === "detached" && head.oid === commitId;
  });
  return (
    <RefClusterView
      refs={refs}
      currentBranch={currentBranch}
      commitId={commitId}
      detachedWorktrees={detachedWorktrees ?? storeDetachedWorktrees}
      isDetachedHead={isDetachedHead ?? storeIsDetachedHead}
      mode={mode}
      maxVisible={maxVisible}
    />
  );
}

function RefClusterView({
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
  const items = useMemo(() => buildClusterItems(refs, currentBranch), [refs, currentBranch]);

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
