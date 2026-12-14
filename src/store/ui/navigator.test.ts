// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";

import { overlayOpen, persistedUiState, sanitizeCollapsedNavSections, useUi } from "@/store/ui";
import { overlayOpenNavigator, sanitizeNavPinned } from "./navigator";
import {
  NAV_SIDEBAR_DEFAULT_WIDTH,
  NAV_SIDEBAR_MAX_WIDTH,
  NAV_SIDEBAR_MIN_WIDTH,
  sanitizeNavSidebarWidth,
} from "./panels";

describe("pinned branch sidebar preferences", () => {
  afterEach(() => {
    useUi.setState({
      navPinned: false,
      navOpen: false,
      navFocusSeq: 0,
      navSidebarWidth: NAV_SIDEBAR_DEFAULT_WIDTH,
    });
  });

  it("defaults navPinned to false, toggles cleanly while closing navOpen, and increments navFocusSeq transiently", () => {
    expect(useUi.getInitialState().navPinned).toBe(false);
    expect(useUi.getState().navPinned).toBe(false);
    expect(useUi.getInitialState().navFocusSeq).toBe(0);

    // Pinning from an open overlay closes the overlay and docks the sidebar.
    useUi.getState().openNav();
    expect(useUi.getState().navOpen).toBe(true);
    useUi.getState().toggleNavPinned();
    expect(useUi.getState().navPinned).toBe(true);
    expect(useUi.getState().navOpen).toBe(false);

    // Unpinning also keeps navOpen false.
    useUi.setState({ navOpen: true });
    useUi.getState().toggleNavPinned();
    expect(useUi.getState().navPinned).toBe(false);
    expect(useUi.getState().navOpen).toBe(false);

    // setNavPinned sanitizes input and closes navOpen.
    useUi.getState().openNav();
    useUi.getState().setNavPinned(true);
    expect(useUi.getState().navPinned).toBe(true);
    expect(useUi.getState().navOpen).toBe(false);

    useUi.getState().openNav();
    useUi.getState().setNavPinned("yes" as never);
    expect(useUi.getState().navPinned).toBe(false);
    expect(useUi.getState().navOpen).toBe(false);

    // focusNavSearch bumps navFocusSeq without persisting it.
    const seqBefore = useUi.getState().navFocusSeq;
    useUi.getState().focusNavSearch();
    useUi.getState().focusNavSearch();
    expect(useUi.getState().navFocusSeq).toBe(seqBefore + 2);
    const saved = persistedUiState(useUi.getState()) as Record<string, unknown>;
    expect(saved).not.toHaveProperty("navFocusSeq");
  });

  it("clamps navSidebarWidth within bounds and persists both preferences across repo switches", () => {
    expect(useUi.getInitialState().navSidebarWidth).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);
    expect(useUi.getState().navSidebarWidth).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);

    useUi.getState().adjustNavSidebarWidth(-500);
    expect(useUi.getState().navSidebarWidth).toBe(NAV_SIDEBAR_MIN_WIDTH);

    useUi.getState().adjustNavSidebarWidth(1000);
    expect(useUi.getState().navSidebarWidth).toBe(NAV_SIDEBAR_MAX_WIDTH);

    useUi.getState().adjustNavSidebarWidth(-160);
    expect(useUi.getState().navSidebarWidth).toBe(360);

    useUi.getState().setNavPinned(true);
    useUi.setState({ navOpen: true });

    const { partialize } = useUi.persist.getOptions();
    expect(partialize?.(useUi.getState())).toMatchObject({
      navPinned: true,
      navSidebarWidth: 360,
    });

    useUi.getState().onRepoSwitched();
    expect(useUi.getState().navPinned).toBe(true);
    expect(useUi.getState().navSidebarWidth).toBe(360);
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("gives keyboard ownership to the floating overlay whenever navOpen is true, and stands down when pinned and docked", () => {
    useUi.setState({ navPinned: false, navOpen: false });
    expect(overlayOpenNavigator(useUi.getState())).toBe(false);
    expect(overlayOpen(useUi.getState())).toBe(false);

    useUi.setState({ navPinned: true, navOpen: false });
    expect(overlayOpenNavigator(useUi.getState())).toBe(false);
    expect(overlayOpen(useUi.getState())).toBe(false);

    useUi.setState({ navPinned: false, navOpen: true });
    expect(overlayOpenNavigator(useUi.getState())).toBe(true);
    expect(overlayOpen(useUi.getState())).toBe(true);

    // Floating overlay raised from PRs/Conflict while navPinned is true still owns the keyboard.
    useUi.setState({ navPinned: true, navOpen: true });
    expect(overlayOpenNavigator(useUi.getState())).toBe(true);
    expect(overlayOpen(useUi.getState())).toBe(true);
  });

  it("sanitizes corrupt navPinned and navSidebarWidth values during persist merge", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();

    expect(sanitizeNavPinned(true)).toBe(true);
    expect(sanitizeNavPinned(false)).toBe(false);
    expect(sanitizeNavPinned("true")).toBe(false);
    expect(sanitizeNavPinned(1)).toBe(false);
    expect(sanitizeNavPinned(null)).toBe(false);
    expect(sanitizeNavPinned(undefined)).toBe(false);

    expect(merge?.({ navPinned: true }, current).navPinned).toBe(true);
    expect(merge?.({ navPinned: false }, current).navPinned).toBe(false);
    expect(merge?.({ navPinned: "true" as never }, current).navPinned).toBe(false);
    expect(merge?.({ navPinned: 1 as never }, current).navPinned).toBe(false);
    expect(merge?.({}, current).navPinned).toBe(false);

    expect(sanitizeNavSidebarWidth(360)).toBe(360);
    expect(sanitizeNavSidebarWidth(100)).toBe(NAV_SIDEBAR_MIN_WIDTH);
    expect(sanitizeNavSidebarWidth(900)).toBe(NAV_SIDEBAR_MAX_WIDTH);
    expect(sanitizeNavSidebarWidth(Number.NaN)).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);
    expect(sanitizeNavSidebarWidth(Number.POSITIVE_INFINITY)).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);
    expect(sanitizeNavSidebarWidth(Number.NEGATIVE_INFINITY)).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);
    expect(sanitizeNavSidebarWidth("360")).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);
    expect(sanitizeNavSidebarWidth(null)).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);
    expect(sanitizeNavSidebarWidth(undefined)).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);

    expect(merge?.({ navSidebarWidth: 380 }, current).navSidebarWidth).toBe(380);
    expect(merge?.({ navSidebarWidth: 120 }, current).navSidebarWidth).toBe(NAV_SIDEBAR_MIN_WIDTH);
    expect(merge?.({ navSidebarWidth: 999 }, current).navSidebarWidth).toBe(NAV_SIDEBAR_MAX_WIDTH);
    expect(merge?.({ navSidebarWidth: Number.NaN }, current).navSidebarWidth).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);
    expect(merge?.({ navSidebarWidth: "wide" as never }, current).navSidebarWidth).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);
    expect(merge?.({}, current).navSidebarWidth).toBe(NAV_SIDEBAR_DEFAULT_WIDTH);
  });
});

describe("collapsed top-level navigator sections", () => {
  afterEach(() => {
    useUi.setState({ collapsedNavSections: {} });
  });

  it("defaults to all expanded, toggles globally, and persists across repo switches", () => {
    expect(useUi.getInitialState().collapsedNavSections).toEqual({});
    expect(useUi.getState().collapsedNavSections).toEqual({});

    useUi.getState().toggleNavSection("tags");
    useUi.getState().toggleNavSection("remotes");
    expect(useUi.getState().collapsedNavSections).toEqual({ tags: true, remotes: true });

    const { partialize } = useUi.persist.getOptions();
    expect(partialize?.(useUi.getState())).toMatchObject({
      collapsedNavSections: { tags: true, remotes: true },
    });

    // Global preference survives repository switches.
    useUi.getState().onRepoSwitched();
    expect(useUi.getState().collapsedNavSections).toEqual({ tags: true, remotes: true });

    // Toggling again removes the key so the section returns to expanded.
    useUi.getState().toggleNavSection("tags");
    expect(useUi.getState().collapsedNavSections).toEqual({ remotes: true });
  });

  it("sanitizes corrupt or unknown collapsedNavSections values during persist merge", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();

    expect(sanitizeCollapsedNavSections(null)).toEqual({});
    expect(sanitizeCollapsedNavSections(undefined)).toEqual({});
    expect(sanitizeCollapsedNavSections("tags")).toEqual({});
    expect(sanitizeCollapsedNavSections(["tags"])).toEqual({});
    expect(
      sanitizeCollapsedNavSections({
        tags: true,
        remotes: false,
        branches: "yes",
        stashes: 1,
        unknownSection: true,
        worktrees: true,
      }),
    ).toEqual({ tags: true, worktrees: true });

    expect(merge?.({ collapsedNavSections: { tags: true, bogus: true } as never }, current).collapsedNavSections).toEqual({
      tags: true,
    });
    expect(merge?.({ collapsedNavSections: ["tags"] as never }, current).collapsedNavSections).toEqual({});
    expect(merge?.({}, current).collapsedNavSections).toEqual({});
  });
});
