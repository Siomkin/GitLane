import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook } from "@testing-library/react";
import { useUi } from "@/store/ui";
import type { FileChange } from "@/lib/api";
import { filterFilesByName, useFileFilter } from "./useFileFilter";

afterEach(() => useUi.setState({ menu: null }));

const typed = () => {
  const hook = renderHook(() => useFileFilter([]));
  act(() => hook.result.current.openFilter());
  act(() => hook.result.current.setQuery("app"));
  return hook;
};

describe("useFileFilter Escape", () => {
  it("closes and clears the filter and stops Escape from reaching window listeners", () => {
    const onWindowKeyDown = vi.fn();
    window.addEventListener("keydown", onWindowKeyDown);
    try {
      const { result } = typed();
      act(() => void fireEvent.keyDown(document.body, { key: "Escape" }));
      expect(result.current.open).toBe(false);
      expect(result.current.query).toBe("");
      expect(onWindowKeyDown).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", onWindowKeyDown);
    }
  });

  it("stands down during IME composition", () => {
    const { result } = typed();
    act(() => void fireEvent.keyDown(document.body, { key: "Escape", isComposing: true }));
    expect(result.current.open).toBe(true);
    expect(result.current.query).toBe("app");
  });

  it("stands down while an overlay is open — that Esc belongs to the menu", () => {
    const { result } = typed();
    useUi.setState({ menu: { kind: "file" } as never });
    act(() => void fireEvent.keyDown(document, { key: "Escape" }));
    expect(result.current.open).toBe(true);
    expect(result.current.query).toBe("app");
  });

  it("stands down while a Base UI popover is open — that Esc belongs to the popover", () => {
    const popover = document.createElement("div");
    popover.setAttribute("data-slot", "popover-content");
    popover.setAttribute("data-open", "");
    document.body.appendChild(popover);
    try {
      const { result } = typed();
      act(() => void fireEvent.keyDown(document, { key: "Escape" }));
      expect(result.current.open).toBe(true);
      expect(result.current.query).toBe("app");
    } finally {
      popover.remove();
    }
  });
});

describe("filterFilesByName", () => {
  const change = (path: string, over: Partial<FileChange> = {}): FileChange => ({
    path,
    status: "M",
    add: 0,
    del: 0,
    binary: false,
    ...over,
  });
  const files = [
    change("src/new.ts", { status: "R", previousPath: "legacy/before.ts" }),
    change("src/copy.ts", { status: "C", previousPath: "legacy/source.ts" }),
  ];
  const names = (query: string) => filterFilesByName(files, query).map((f) => f.path);

  it("finds a renamed file by its old or new name", () => {
    expect(names("BEFORE")).toEqual(["src/new.ts"]);
    expect(names("new")).toEqual(["src/new.ts"]);
  });

  it("ignores the old folder and a copy's source", () => {
    expect(names("legacy")).toEqual([]);
    expect(names("source")).toEqual([]);
  });

  it("finds an include row by its file's old name", () => {
    const rows = files.map((file) => ({ path: file.path, file, checked: true }));
    expect(filterFilesByName(rows, "before")).toEqual([rows[0]]);
  });
});
