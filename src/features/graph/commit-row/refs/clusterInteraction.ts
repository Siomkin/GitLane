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
