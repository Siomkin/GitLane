import { useMemo, useState } from "react";
import {
  DEFAULT_INLINE_MAX_VISIBLE,
  canExpandGroupInline,
  partitionClusterDisplay,
  type ClusterDisplayInput,
  type ClusterDisplayPartition,
} from "@/features/graph/refCluster";

export type ClusterInteraction =
  | { kind: "collapsed" }
  | { kind: "inline-expanded"; base: string }
  | { kind: "popover"; expandedBase: string | null; inlineExpandedBase: string | null };

export const COLLAPSED_INTERACTION: ClusterInteraction = { kind: "collapsed" };

/** Extract the inline-expanded group base from any cluster interaction state. */
export const getInlineExpandedBase = (interaction: ClusterInteraction): string | null =>
  interaction.kind === "inline-expanded"
    ? interaction.base
    : interaction.kind === "popover"
      ? interaction.inlineExpandedBase
      : null;

/** Pure transition for opening or closing the overflow popover while
 * preserving any active inline combined-ref split (so its `+N` trigger stays
 * mounted and receives focus back on close). */
export function transitionPopoverOpen(
  current: ClusterInteraction,
  nextOpen: boolean,
): ClusterInteraction {
  if (nextOpen) {
    return {
      kind: "popover",
      expandedBase: null,
      inlineExpandedBase: getInlineExpandedBase(current),
    };
  }
  return current.kind === "popover" && current.inlineExpandedBase !== null
    ? { kind: "inline-expanded", base: current.inlineExpandedBase }
    : COLLAPSED_INTERACTION;
}

/** Pure transition for splitting/recombining a combined branch inside the popover. */
export function transitionPopoverGroupToggle(
  current: ClusterInteraction,
  base: string,
): ClusterInteraction {
  const nextExpanded =
    current.kind === "popover" && current.expandedBase === base ? null : base;
  return {
    kind: "popover",
    expandedBase: nextExpanded,
    inlineExpandedBase: current.kind === "popover" ? current.inlineExpandedBase : null,
  };
}

/** Pure transition for toggling a combined branch pill on the commit row:
 * closes the popover when clicking the pill that opened it, toggles inline
 * expansion when it fits within `maxVisible`, or opens/updates the popover
 * pre-expanded when it would overflow the row. */
export function transitionRowGroupToggle(
  current: ClusterInteraction,
  base: string,
  inlineExpandedBase: string | null,
  canExpandInline: boolean,
): ClusterInteraction {
  if (current.kind === "popover" && current.expandedBase === base) {
    return transitionPopoverOpen(current, false);
  }
  if (inlineExpandedBase === base) {
    return COLLAPSED_INTERACTION;
  }
  if (canExpandInline) {
    return { kind: "inline-expanded", base };
  }
  return {
    kind: "popover",
    expandedBase: base,
    inlineExpandedBase: getInlineExpandedBase(current),
  };
}

/** Owns a commit row's inline group-expansion and overflow-popover state
 * transitions, deriving the row partition from `refCluster.ts`. */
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
