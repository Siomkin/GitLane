import { headStateOf } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { useDetachedWorktreesAt } from "@/features/graph/commit-row/useDetachedWorktrees";
import { RefClusterView, type RefClusterProps } from "./RefClusterView";

export function RefClusterFromStore({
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
