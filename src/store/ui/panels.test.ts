import { describe, expect, it } from "vitest";
import {
  createPanelWidthsSlice,
  persistedPanelWidths,
  RIGHT_RAIL_WIDTH,
  sanitizeConflictView,
  sanitizeRightPanelCollapsed,
  type PanelWidthsSlice,
} from "./panels";

function makeSlice() {
  let state: PanelWidthsSlice;
  const set = (updater: Partial<PanelWidthsSlice> | ((s: PanelWidthsSlice) => Partial<PanelWidthsSlice>)) => {
    const patch = typeof updater === "function" ? updater(state) : updater;
    state = { ...state, ...patch };
  };
  state = createPanelWidthsSlice(set);
  return { get: () => state };
}

describe("panels slice — rightPanelCollapsed", () => {
  it("defaults to expanded with RIGHT_RAIL_WIDTH = 44 and includes it in persisted keys", () => {
    const { get } = makeSlice();
    expect(RIGHT_RAIL_WIDTH).toBe(44);
    expect(get().rightPanelCollapsed).toBe(false);
    expect(persistedPanelWidths(get())).toMatchObject({ rightPanelCollapsed: false });
  });

  it("sets and toggles rightPanelCollapsed without changing rightWidth", () => {
    const { get } = makeSlice();
    const initialWidth = get().rightWidth;

    get().setRightPanelCollapsed(true);
    expect(get().rightPanelCollapsed).toBe(true);
    expect(get().rightWidth).toBe(initialWidth);

    // No-op when setting to the same value
    get().setRightPanelCollapsed(true);
    expect(get().rightPanelCollapsed).toBe(true);

    get().toggleRightPanelCollapsed();
    expect(get().rightPanelCollapsed).toBe(false);
    expect(get().rightWidth).toBe(initialWidth);
  });

  it("sanitizes corrupt persisted values safely to false", () => {
    expect(sanitizeRightPanelCollapsed(true)).toBe(true);
    expect(sanitizeRightPanelCollapsed(false)).toBe(false);
    expect(sanitizeRightPanelCollapsed("true")).toBe(false);
    expect(sanitizeRightPanelCollapsed(1)).toBe(false);
    expect(sanitizeRightPanelCollapsed(null)).toBe(false);
    expect(sanitizeRightPanelCollapsed(undefined)).toBe(false);
    expect(sanitizeRightPanelCollapsed({})).toBe(false);
  });
});

describe("panels slice — conflictView", () => {
  it("persists the picked view and falls back to three-way", () => {
    const { get } = makeSlice();
    get().setConflictView("split");
    expect(persistedPanelWidths(get())).toMatchObject({ conflictView: "split" });
    expect(sanitizeConflictView("split")).toBe("split");
    expect(sanitizeConflictView("diagonal")).toBe("three-way");
    expect(sanitizeConflictView(undefined)).toBe("three-way");
  });
});
