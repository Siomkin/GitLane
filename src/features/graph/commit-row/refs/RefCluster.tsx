import { DEFAULT_INLINE_MAX_VISIBLE } from "@/features/graph/columns/refVisibility";
import { RefClusterFromStore } from "./RefClusterFromStore";
import { RefClusterMode, RefClusterView, type RefClusterProps } from "./RefClusterView";

export { RefClusterMode };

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
