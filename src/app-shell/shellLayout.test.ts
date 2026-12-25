import { describe, expect, it } from "vitest";

import { deriveShellLayout, shellLayoutColumns, type ShellLayoutInput } from "./shellLayout";

/** Baseline: history tab — the default center + inspector grid. */
const base: ShellLayoutInput = { view: "history" };

describe("deriveShellLayout", () => {
  it("defaults to the center + right-inspector split", () => {
    expect(deriveShellLayout(base)).toBe("inspect");
  });

  it("collapses every overlay/inspection view onto the inspector split", () => {
    // Compare, file history, stacked review, file view, changes tab, and a
    // committed-file review all live in the same grid — only the panes differ.
    for (const view of ["inspect", "stacked", "file", "changes", "review", "review-commit"] as const) {
      expect(deriveShellLayout({ view })).toBe("inspect");
    }
  });

  it("gives the pulls tab the two-pane PR layout even when navPinned is true", () => {
    expect(deriveShellLayout({ view: "pulls" })).toBe("pulls");
    expect(deriveShellLayout({ view: "pulls", navPinned: true })).toBe("pulls");
  });

  it("lets a conflict operation take over the whole center even when navPinned is true", () => {
    expect(deriveShellLayout({ view: "conflict" })).toBe("conflict");
    expect(deriveShellLayout({ view: "conflict", navPinned: true })).toBe("conflict");
    expect(deriveShellLayout({ view: "pulls" })).not.toBe("conflict");
  });

  it("uses the 3-pane inspect-pinned arm only on history and yields on all other inspect views", () => {
    expect(deriveShellLayout({ view: "history", navPinned: false })).toBe("inspect");
    expect(deriveShellLayout({ view: "history", navPinned: true })).toBe("inspect-pinned");
    for (const view of ["inspect", "stacked", "file", "changes", "review", "review-commit"] as const) {
      expect(deriveShellLayout({ view, navPinned: true })).toBe("inspect");
    }
  });
});

describe("shellLayoutColumns", () => {
  it("maps each layout key to one column template", () => {
    const widths = { leftWidth: 560, rightWidth: 420 };
    expect(shellLayoutColumns("conflict", widths)).toBe("minmax(0,1fr)");
    expect(shellLayoutColumns("pulls", widths)).toBe("560px 6px minmax(0,1fr)");
    expect(shellLayoutColumns("inspect", widths)).toBe("minmax(0,1fr) 6px clamp(280px, 34vw, 420px)");
    expect(shellLayoutColumns("inspect-pinned", widths)).toBe(
      "clamp(250px, calc(100% - clamp(280px, 34vw, 420px) - 312px), 300px) 6px minmax(0,1fr) 6px clamp(280px, 34vw, 420px)",
    );
  });

  it("follows the user's resizable pane widths while capping the pinned sidebar to reserve center space", () => {
    expect(shellLayoutColumns("pulls", { leftWidth: 320, rightWidth: 420, navSidebarWidth: 360 })).toBe(
      "320px 6px minmax(0,1fr)",
    );
    expect(shellLayoutColumns("conflict", { leftWidth: 320, rightWidth: 420, navSidebarWidth: 360 })).toBe(
      "minmax(0,1fr)",
    );
    expect(shellLayoutColumns("inspect", { leftWidth: 560, rightWidth: 900, navSidebarWidth: 360 })).toBe(
      "minmax(0,1fr) 6px clamp(280px, 34vw, 900px)",
    );
    expect(
      shellLayoutColumns("inspect-pinned", { leftWidth: 560, rightWidth: 420, navSidebarWidth: 380 }),
    ).toBe(
      "clamp(250px, calc(100% - clamp(280px, 34vw, 420px) - 312px), 380px) 6px minmax(0,1fr) 6px clamp(280px, 34vw, 420px)",
    );
    // Even at max saved sidebar width (520px), the left track clamps below 100% - rightTrack - 312px
    // (300px usable center pane + two 6px resizers) while honoring 520px on wider viewports.
    expect(
      shellLayoutColumns("inspect-pinned", { leftWidth: 560, rightWidth: 374, navSidebarWidth: 520 }),
    ).toBe(
      "clamp(250px, calc(100% - clamp(280px, 34vw, 374px) - 312px), 520px) 6px minmax(0,1fr) 6px clamp(280px, 34vw, 374px)",
    );
  });

  it("reserves the 44px utility rail track when rightPanelCollapsed is true", () => {
    expect(
      shellLayoutColumns("inspect", { leftWidth: 300, rightWidth: 420, rightPanelCollapsed: true }),
    ).toBe("minmax(0,1fr) 6px 44px");
    expect(
      shellLayoutColumns("inspect-pinned", {
        leftWidth: 300,
        rightWidth: 420,
        navSidebarWidth: 360,
        rightPanelCollapsed: true,
      }),
    ).toBe("clamp(250px, calc(100% - 44px - 312px), 360px) 6px minmax(0,1fr) 6px 44px");
    // Pulls and conflict layouts do not render the right inspector panel.
    expect(
      shellLayoutColumns("pulls", { leftWidth: 300, rightWidth: 420, rightPanelCollapsed: true }),
    ).toBe("300px 6px minmax(0,1fr)");
    expect(
      shellLayoutColumns("conflict", { leftWidth: 300, rightWidth: 420, rightPanelCollapsed: true }),
    ).toBe("minmax(0,1fr)");
  });
});
