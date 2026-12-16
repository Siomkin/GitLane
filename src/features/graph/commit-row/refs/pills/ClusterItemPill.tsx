import { isCurrentRef, type ClusterItem } from "@/features/graph/commit-row/refs/refClusterModel";
import { CombinedRefPill } from "./CombinedRefPill";
import { RefPill } from "./RefPill";

/** Render one ClusterItem slot as either a collapsible CombinedRefPill or a
 * plain RefPill. Shared by RefCluster and RefOverflowPopover so pill wiring
 * stays identical across the row and the overflow popover. */
export function ClusterItemPill({
  item,
  currentBranch,
  commitId,
  expandedBase,
  onToggleGroup,
}: {
  item: ClusterItem;
  currentBranch: string | null;
  commitId: string;
  expandedBase: string | null;
  onToggleGroup: (base: string) => void;
}) {
  if (item.type === "group") {
    return (
      <CombinedRefPill
        base={item.base}
        local={item.local}
        remotes={item.remotes}
        current={item.base === currentBranch}
        expanded={expandedBase === item.base}
        onToggle={() => onToggleGroup(item.base)}
        targetSha={commitId}
      />
    );
  }
  return (
    <RefPill
      refLabel={item.ref}
      current={isCurrentRef(item.ref, currentBranch)}
      targetSha={commitId}
    />
  );
}
