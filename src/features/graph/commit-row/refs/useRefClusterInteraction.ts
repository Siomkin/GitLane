import { useMemo, useState } from "react";
import { DEFAULT_INLINE_MAX_VISIBLE } from "@/features/graph/columns/refVisibility";
import {
  COLLAPSED_INTERACTION,
  getInlineExpandedBase,
  transitionPopoverGroupToggle,
  transitionPopoverOpen,
  transitionRowGroupToggle,
  type ClusterInteraction,
} from "./clusterInteraction";
import {
  canExpandGroupInline,
  partitionClusterDisplay,
  type ClusterDisplayInput,
  type ClusterDisplayPartition,
} from "./refClusterModel";

/** Owns a commit row's inline group-expansion and overflow-popover state
 * transitions, deriving the row partition from `refClusterModel.ts`. */
export function useRefClusterInteraction<TWorktree>({
  isDetachedHead,
  items,
  detachedWorktrees,
  maxVisible = DEFAULT_INLINE_MAX_VISIBLE,
}: Omit<ClusterDisplayInput<TWorktree>, "expandedBase">): {
  partition: ClusterDisplayPartition<TWorktree>;
  popoverOpen: boolean;
  popoverExpandedBase: string | null;
  toggleRowGroup: (base: string) => void;
  setPopoverOpen: (open: boolean) => void;
  togglePopoverGroup: (base: string) => void;
} {
  const [interaction, setInteraction] = useState<ClusterInteraction>(COLLAPSED_INTERACTION);
  const requestedInlineBase = getInlineExpandedBase(interaction);

  const partition = useMemo(
    () =>
      partitionClusterDisplay({
        isDetachedHead,
        items,
        detachedWorktrees,
        maxVisible,
        expandedBase: requestedInlineBase,
      }),
    [isDetachedHead, items, detachedWorktrees, maxVisible, requestedInlineBase],
  );

  const toggleRowGroup = (base: string) => {
    const canExpand = canExpandGroupInline(
      { isDetachedHead, items, detachedWorktrees, maxVisible },
      base,
    );
    setInteraction((cur) =>
      transitionRowGroupToggle(cur, base, partition.inlineExpandedBase, canExpand),
    );
  };

  const setPopoverOpen = (nextOpen: boolean) => {
    setInteraction((cur) => transitionPopoverOpen(cur, nextOpen));
  };

  const togglePopoverGroup = (base: string) => {
    setInteraction((cur) => transitionPopoverGroupToggle(cur, base));
  };

  return {
    partition,
    popoverOpen: interaction.kind === "popover",
    popoverExpandedBase: interaction.kind === "popover" ? interaction.expandedBase : null,
    toggleRowGroup,
    setPopoverOpen,
    togglePopoverGroup,
  };
}
