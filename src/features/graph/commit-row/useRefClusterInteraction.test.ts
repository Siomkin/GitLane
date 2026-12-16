import { describe, expect, it } from "vitest";
import {
  COLLAPSED_INTERACTION,
  getInlineExpandedBase,
  transitionPopoverGroupToggle,
  transitionPopoverOpen,
  transitionRowGroupToggle,
  type ClusterInteraction,
} from "./useRefClusterInteraction";

describe("useRefClusterInteraction transitions", () => {
  it("extracts inlineExpandedBase from both inline-expanded and popover states", () => {
    expect(getInlineExpandedBase(COLLAPSED_INTERACTION)).toBeNull();
    expect(getInlineExpandedBase({ kind: "inline-expanded", base: "main" })).toBe("main");
    expect(
      getInlineExpandedBase({ kind: "popover", expandedBase: "feat", inlineExpandedBase: "main" }),
    ).toBe("main");
    expect(
      getInlineExpandedBase({ kind: "popover", expandedBase: "feat", inlineExpandedBase: null }),
    ).toBeNull();
  });

  it("preserves an active inline split across popover open and restores it on close", () => {
    const inlineSplit: ClusterInteraction = { kind: "inline-expanded", base: "main" };
    const opened = transitionPopoverOpen(inlineSplit, true);
    expect(opened).toEqual({ kind: "popover", expandedBase: null, inlineExpandedBase: "main" });

    const closed = transitionPopoverOpen(opened, false);
    expect(closed).toEqual(inlineSplit);
  });

  it("returns to collapsed on close when no inline split was active", () => {
    const opened = transitionPopoverOpen(COLLAPSED_INTERACTION, true);
    expect(opened).toEqual({ kind: "popover", expandedBase: null, inlineExpandedBase: null });
    expect(transitionPopoverOpen(opened, false)).toEqual(COLLAPSED_INTERACTION);
  });

  it("toggles popover-expanded group without clobbering inlineExpandedBase", () => {
    const start: ClusterInteraction = {
      kind: "popover",
      expandedBase: null,
      inlineExpandedBase: "main",
    };
    const expanded = transitionPopoverGroupToggle(start, "feature");
    expect(expanded).toEqual({
      kind: "popover",
      expandedBase: "feature",
      inlineExpandedBase: "main",
    });
    const collapsed = transitionPopoverGroupToggle(expanded, "feature");
    expect(collapsed).toEqual(start);
  });

  it("toggles an oversized combined row pill open on first click and closed on second click", () => {
    const opened = transitionRowGroupToggle(COLLAPSED_INTERACTION, "multi-remote", null, false);
    expect(opened).toEqual({
      kind: "popover",
      expandedBase: "multi-remote",
      inlineExpandedBase: null,
    });
    expect(transitionRowGroupToggle(opened, "multi-remote", null, false)).toEqual(
      COLLAPSED_INTERACTION,
    );

    // Switching to another oversized combined pill keeps popover open on the new branch.
    expect(transitionRowGroupToggle(opened, "other-branch", null, false)).toEqual({
      kind: "popover",
      expandedBase: "other-branch",
      inlineExpandedBase: null,
    });

    // Preserves any active inline split when closing via the second click.
    const withInline: ClusterInteraction = {
      kind: "popover",
      expandedBase: "multi-remote",
      inlineExpandedBase: "main",
    };
    expect(transitionRowGroupToggle(withInline, "multi-remote", "main", false)).toEqual({
      kind: "inline-expanded",
      base: "main",
    });
  });
});
