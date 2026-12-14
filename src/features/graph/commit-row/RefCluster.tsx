import { useMemo, useRef, useState } from "react";
import { headStateOf, type RefLabel } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useRepo } from "@/store/repo";
import {
  DEFAULT_INLINE_MAX_VISIBLE,
  buildClusterItems,
  canExpandGroupInline,
  clusterItemKey,
  partitionClusterDisplay,
} from "@/features/graph/refCluster";
import { ClusterItemPill } from "./ClusterItemPill";
import { DetachedHeadPill } from "./DetachedHeadPill";
import { RefOverflowPopover } from "./RefOverflowPopover";
import { useDetachedWorktreesAt, type DetachedWorktreeAt } from "./useDetachedWorktrees";
import { WorktreePill } from "./WorktreePill";

export const RefClusterMode = {
  Inline: "inline",
  Column: "column",
} as const;
export type RefClusterMode = (typeof RefClusterMode)[keyof typeof RefClusterMode];

interface RefClusterProps {
  refs: RefLabel[];
  currentBranch: string | null;
  /** The commit this row renders — i.e. the oid every ref here points to, used
   * as a tag's checkout/branch target. */
  commitId: string;
  detachedWorktrees?: readonly DetachedWorktreeAt[];
  isDetachedHead?: boolean;
  /** Inline mode caps cluster width at 60% so the commit summary always keeps
   * visible space; column mode fills the dedicated Branch / Tag cell. */
  mode?: RefClusterMode;
  /** Maximum badges shown directly on the row when no overflow occurs. */
  maxVisible?: number;
}

type ClusterInteraction =
  | { kind: "collapsed" }
  | { kind: "inline-expanded"; base: string }
  | { kind: "popover"; expandedBase: string | null; inlineExpandedBase: string | null };

const COLLAPSED_INTERACTION: ClusterInteraction = { kind: "collapsed" };

const getInlineExpandedBase = (interaction: ClusterInteraction): string | null =>
  interaction.kind === "inline-expanded"
    ? interaction.base
    : interaction.kind === "popover"
      ? interaction.inlineExpandedBase
      : null;

/** A commit's refs rendered as pills on the row. A local branch and the
 * remote-tracking ref(s) of the same name collapse into one pill (saved width
 * for the common in-sync case); clicking it splits them inline when the
 * expanded pills fit within `maxVisible`, or opens the overflow popover with
 * that group pre-expanded when they would overflow the row.
 * Detached worktrees parked on the commit trail the refs as worktree pills —
 * they aren't refs, but they're the only way such a checkout shows up here.
 * A detached HEAD leads with the HEAD pill: no ref carries the ✓ then, so the
 * checked-out row would otherwise be unlabelled. */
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
  const [interaction, setInteraction] = useState<ClusterInteraction>(COLLAPSED_INTERACTION);
  const items = useMemo(() => buildClusterItems(refs, currentBranch), [refs, currentBranch]);

  const expandedBase = getInlineExpandedBase(interaction);
  const popoverOpen = interaction.kind === "popover";
  const popoverExpandedBase = interaction.kind === "popover" ? interaction.expandedBase : null;

  const partition = useMemo(
    () =>
      partitionClusterDisplay({
        isDetachedHead,
        items,
        detachedWorktrees,
        maxVisible,
        expandedBase,
      }),
    [isDetachedHead, items, detachedWorktrees, maxVisible, expandedBase],
  );
  if (partition.totalCount === 0) return null;

  const handleToggleRowGroup = (base: string) => {
    if (partition.inlineExpandedBase === base) {
      setInteraction(COLLAPSED_INTERACTION);
      return;
    }
    if (
      canExpandGroupInline(
        { isDetachedHead, items, detachedWorktrees, maxVisible },
        base,
      )
    ) {
      setInteraction({ kind: "inline-expanded", base });
      return;
    }
    // Splitting this group would exceed the row's visible cap — keep the row
    // collapsed and open the popover with this group already split instead.
    setInteraction({ kind: "popover", expandedBase: base, inlineExpandedBase: null });
  };

  const handlePopoverOpenChange = (nextOpen: boolean) => {
    setInteraction((cur) => {
      if (nextOpen) {
        return { kind: "popover", expandedBase: null, inlineExpandedBase: getInlineExpandedBase(cur) };
      }
      return cur.kind === "popover" && cur.inlineExpandedBase !== null
        ? { kind: "inline-expanded", base: cur.inlineExpandedBase }
        : COLLAPSED_INTERACTION;
    });
  };

  const handlePopoverExpandedBaseChange = (base: string | null) => {
    setInteraction((cur) => ({
      kind: "popover",
      expandedBase: base,
      inlineExpandedBase: cur.kind === "popover" ? cur.inlineExpandedBase : null,
    }));
  };
  return (
    <div
      ref={clusterRef}
      data-testid="ref-cluster"
      className={cn(
        "flex min-w-0 items-center gap-1.5",
        mode === RefClusterMode.Inline ? "max-w-[60%] shrink" : "w-full",
      )}
    >
      {/* `-m-1 p-1` expands the clip box by 4px on all sides without shifting
          layout so 2px focus rings and 3px drag-drop shadows never clip. */}
      <div
        data-testid="ref-cluster-pills"
        className="-m-1 flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden p-1 [&>span]:min-w-0 [&>span]:max-w-full [&>span]:shrink"
      >
        {partition.showDetachedHead && <DetachedHeadPill />}
        {partition.visibleItems.map((it) => (
          <ClusterItemPill
            key={clusterItemKey(it)}
            item={it}
            currentBranch={currentBranch}
            commitId={commitId}
            expandedBase={partition.inlineExpandedBase}
            onToggleGroup={handleToggleRowGroup}
          />
        ))}
        {partition.visibleWorktrees.map((wt) => (
          <WorktreePill key={wt.path} wt={wt} />
        ))}
      </div>
      {(partition.overflowCount > 0 || popoverOpen) && (
        <RefOverflowPopover
          open={popoverOpen}
          onOpenChange={handlePopoverOpenChange}
          expandedBase={popoverExpandedBase}
          onExpandedBaseChange={handlePopoverExpandedBaseChange}
          overflowCount={partition.overflowCount}
          totalCount={partition.totalCount}
          anchorRef={clusterRef}
          isDetachedHead={isDetachedHead}
          items={items}
          detachedWorktrees={detachedWorktrees}
          currentBranch={currentBranch}
          commitId={commitId}
        />
      )}
    </div>
  );
}
