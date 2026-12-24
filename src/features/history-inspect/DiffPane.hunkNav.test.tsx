import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiffHunk, DiffLine, FileDiff } from "@/lib/api";
import { DiffPane } from "./DiffPane";

let scrollToSpy: ReturnType<typeof vi.spyOn>;

beforeAll(() => {
  const isScroll = (el: HTMLElement) => el.getAttribute("data-testid") === "inspect-diff-scroll";
  const rect = (height: number, width = 600): DOMRect =>
    ({ height, width, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      return isScroll(this) ? 400 : 22;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 600 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get() {
      return this.offsetHeight;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get() {
      return this.offsetWidth;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
    configurable: true,
    value(this: HTMLElement) {
      if (this.hasAttribute("data-index")) return rect(22);
      return isScroll(this) ? rect(400) : rect(0);
    },
  });
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get() {
      if (!isScroll(this)) return 0;
      return Number.parseFloat((this.lastElementChild as HTMLElement | null)?.style.height ?? "0");
    },
  });
});

beforeEach(() => {
  scrollToSpy = vi
    .spyOn(HTMLElement.prototype, "scrollTo")
    .mockImplementation(function (this: HTMLElement, options?: ScrollToOptions | number, y?: number) {
      this.scrollTop = typeof options === "number" ? (y ?? 0) : (options?.top ?? this.scrollTop);
      // Browsers fire these after the call returns, so never during a React commit.
      queueMicrotask(() => {
        this.dispatchEvent(new Event("scroll"));
        this.dispatchEvent(new Event("scrollend"));
      });
    } as never);
});

afterEach(() => {
  scrollToSpy.mockRestore();
});

const hunk = (index: number): DiffHunk => ({
  header: `@@ -${index * 1000 + 1},100 +${index * 1000 + 1},100 @@`,
  lines: Array.from(
    { length: 100 },
    (_, i): DiffLine => ({
      kind: "add",
      oldNo: null,
      newNo: index * 1000 + i + 1,
      content: `pane hunk${index} line${i}`,
    }),
  ),
});

const multiHunkDiff = (): FileDiff => ({
  path: "src/pane.ts",
  status: "M",
  add: 300,
  del: 0,
  binary: false,
  truncated: false,
  hunks: [hunk(0), hunk(1), hunk(2)],
});

describe("DiffPane hunk navigation", () => {
  it("steps and wraps hunks with toolbar buttons and keyboard shortcuts", async () => {
    const { container } = render(
      <DiffPane loading={false} diff={multiHunkDiff()} error={null} emptyLabel="Select a file." />,
    );

    expect(screen.getByRole("toolbar", { name: "Difference navigation" })).toBeInTheDocument();
    expect(container.textContent).toContain("pane hunk0 line0");
    expect(container.textContent).not.toContain("pane hunk1 line0");

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("pane hunk1 line0"));
    expect(scrollToSpy).toHaveBeenCalled();

    fireEvent.keyDown(window, { code: "ArrowDown", altKey: true });
    await waitFor(() => expect(container.textContent).toContain("pane hunk2 line0"));

    fireEvent.keyDown(window, { code: "ArrowUp", altKey: true });
    await waitFor(() => expect(container.textContent).toContain("pane hunk1 line0"));

    fireEvent.click(screen.getByRole("button", { name: "Previous difference" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous difference" }));
    await waitFor(() => expect(container.textContent).toContain("pane hunk2 line0"));
    expect(screen.getByText("3 / 3")).toBeInTheDocument();
  });

  it("steps between changed blocks in whole-file mode and hides the toolbar when empty", async () => {
    const lines: DiffLine[] = Array.from({ length: 240 }, (_, i) => {
      if (i === 5) return { kind: "add", oldNo: null, newNo: i + 1, content: "whole pane change A" };
      if (i === 180) return { kind: "add", oldNo: null, newNo: i + 1, content: "whole pane change B" };
      return { kind: "ctx", oldNo: i + 1, newNo: i + 1, content: `pane ctx ${i}` };
    });
    const wholeDiff: FileDiff = {
      path: "src/pane.ts",
      status: "M",
      add: 2,
      del: 0,
      binary: false,
      truncated: false,
      wholeFile: true,
      hunks: [{ header: "@@ -1,240 +1,240 @@", lines }],
    };

    const { container, rerender } = render(
      <DiffPane loading={false} diff={wholeDiff} error={null} emptyLabel="Select a file." />,
    );
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("whole pane change B"));
    expect(screen.getByText("2 / 2")).toBeInTheDocument();

    rerender(
      <DiffPane
        loading={false}
        diff={{ ...wholeDiff, truncated: true, wholeFile: false, hunks: [] }}
        error={null}
        emptyLabel="Select a file."
      />,
    );
    expect(screen.queryByRole("toolbar", { name: "Difference navigation" })).not.toBeInTheDocument();
  });

  it("keeps the viewport for a new diff of the same selection and lands on another one", () => {
    const pane = (landingKey: string) => (
      <DiffPane
        loading={false}
        diff={multiHunkDiff()}
        error={null}
        emptyLabel="Select a file."
        landingKey={landingKey}
      />
    );
    const { rerender } = render(pane("a"));
    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    expect(screen.getByText("2 / 3")).toBeInTheDocument();

    scrollToSpy.mockClear();
    rerender(pane("a"));
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    expect(scrollToSpy).not.toHaveBeenCalled();

    rerender(pane("b"));
    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    expect(scrollToSpy).toHaveBeenCalled();
  });
});
