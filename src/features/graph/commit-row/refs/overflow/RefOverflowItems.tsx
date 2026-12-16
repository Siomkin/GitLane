import { clusterItemKey, type ClusterItem } from "@/features/graph/commit-row/refs/refClusterModel";
import { ClusterItemPill } from "@/features/graph/commit-row/refs/pills/ClusterItemPill";

/** Render a section's cluster items inside the overflow popover using the
 * shared `ClusterItemPill` so checkout, drag, and context menus match the row. */
export function RefOverflowItems({
  items,
  currentBranch,
  commitId,
  expandedBase,
  onToggleGroup,
}: {
  items: readonly ClusterItem[];
  currentBranch: string | null;
  commitId: string;
  expandedBase: string | null;
  onToggleGroup: (base: string) => void;
}) {
  return (
    <>
      {items.map((item) => (
        <ClusterItemPill
          key={clusterItemKey(item)}
          item={item}
          currentBranch={currentBranch}
          commitId={commitId}
          expandedBase={expandedBase}
          onToggleGroup={onToggleGroup}
        />
      ))}
    </>
  );
}
