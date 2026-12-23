import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook } from "@testing-library/react";
import type { FileChange } from "@/lib/api";
import { useUi } from "@/store/ui";
import type { IncludeRow } from "@/features/changes/working-inspector/model/includeList";
import { filterFilesByName, useFileFilter } from "./useFileFilter";

afterEach(() => useUi.setState({ menu: null }));

const typed = () => {
  const hook = renderHook(() => useFileFilter([]));
  act(() => hook.result.current.openFilter());
  act(() => hook.result.current.setQuery("app"));
  return hook;
};

describe("filterFilesByName", () => {
  it("matches FileChange basenames with trimmed case-insensitive queries and ignores directory segments", () => {
    const files: FileChange[] = [
      { path: "src/app/main.ts", status: "M", add: 1, del: 0, binary: false },
      { path: "src/core/AppShell.tsx", status: "M", add: 1, del: 0, binary: false },
    ];
    expect(filterFilesByName(files, "   ")).toBe(files);
    const matches = filterFilesByName(files, "  APP ");
    expect(matches).toHaveLength(1);
    expect(matches[0]).toBe(files[1]);
  });

  it("preserves IncludeRow identity, source, and checked state", () => {
    const rows: IncludeRow[] = [
      {
        path: "src/config.ts",
        file: { path: "src/config.ts", status: "M", add: 1, del: 0, binary: false },
        source: "staged",
        key: "staged:src/config.ts",
        checked: "mixed",
      },
      {
        path: "config/index.ts",
        file: { path: "config/index.ts", status: "U", add: 1, del: 0, binary: false },
        source: "unstaged",
        key: "unstaged:config/index.ts",
        checked: false,
      },
    ];
    const matches = filterFilesByName(rows, " CONFIG ");
    expect(matches).toHaveLength(1);
    expect(matches[0]).toBe(rows[0]);
    expect(matches[0]?.source).toBe("staged");
    expect(matches[0]?.checked).toBe("mixed");
  });
});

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

describe("useFileFilter memoization", () => {
  it("preserves filtered array identity across rerenders when files and matchQuery are unchanged", () => {
    const files: FileChange[] = [
      { path: "src/alpha.ts", status: "M", add: 1, del: 0, binary: false },
      { path: "src/beta.ts", status: "M", add: 1, del: 0, binary: false },
    ];
    const { result, rerender } = renderHook(
      ({ items }: { items: FileChange[] }) => useFileFilter(items),
      { initialProps: { items: files } },
    );
    act(() => result.current.setQuery("alpha"));
    const first = result.current.filtered;
    expect(first).toHaveLength(1);

    rerender({ items: files });
    expect(result.current.filtered).toBe(first);
  });
});
