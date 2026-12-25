import { describe, it, expect } from "vitest";
import { OVERLAYS } from "./AppOverlays";

describe("AppOverlays", () => {
  it("registers each overlay once, with a close unless it is always present", () => {
    const ids = OVERLAYS.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    const silent = OVERLAYS.filter((o) => o.close === null).map((o) => o.id);
    expect(silent).toEqual(["toasts", "tooltip"]);
  });

  it("paints the confirm above every dialog that can raise one", () => {
    const ids = OVERLAYS.map((o) => o.id);
    expect(ids.slice(ids.indexOf("confirm") + 1)).toEqual(["toasts", "tooltip"]);
  });

  it("gives every closable overlay an open flag", () => {
    const missing = OVERLAYS.filter((o) => o.close !== null && !o.isOpen).map((o) => o.id);
    expect(missing).toEqual([]);
  });
});
