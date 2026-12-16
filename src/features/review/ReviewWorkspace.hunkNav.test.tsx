import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DiffHunk, DiffLine, FileDiff } from "@/lib/api";
import { DiffWhitespace } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { ReviewWorkspace } from "./ReviewWorkspace";

const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
const scrollHeightDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");

const isScroll = (el: HTMLElement) => {
  const id = el.getAttribute("data-testid");
  return id === "review-unified-scroll" || id === "review-split-scroll";
};

beforeAll(() => {
  const rect = (height: number, width = 600): DOMRect =>
    ({ height, width, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      return isScroll(this) ? 400 : 19;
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
      if (this.hasAttribute("data-index")) return rect(19);
      return isScroll(this) ? rect(400) : rect(0, 0);
    },
  });
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get() {
      if (!isScroll(this)) return 0;
      return Number.parseFloat((this.lastElementChild as HTMLElement | null)?.style.height ?? "0");
    },
  });
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value: function scrollTo(options?: ScrollToOptions | number, y?: number) {
      this.scrollTop = typeof options === "number" ? (y ?? 0) : (options?.top ?? this.scrollTop);
      this.dispatchEvent(new Event("scroll"));
      this.dispatchEvent(new Event("scrollend"));
    },
  });
});

afterAll(() => {
  if (scrollToDescriptor) Object.defineProperty(HTMLElement.prototype, "scrollTo", scrollToDescriptor);
  if (scrollHeightDescriptor) {
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", scrollHeightDescriptor);
  }
});

const hunk = (index: number, lineCount = 150): DiffHunk => ({
  header: `@@ -${index * 1000 + 1},${lineCount} +${index * 1000 + 1},${lineCount} @@`,
  lines: Array.from(
    { length: lineCount },
    (_, i): DiffLine => ({
      kind: "add",
      oldNo: null,
      newNo: index * 1000 + i + 1,
      content: `hunk${index}line${i}`,
    }),
  ),
});

const multiHunkDiff = (): FileDiff => ({
  path: "src/multi.ts",
  status: "M",
  add: 450,
  del: 0,
  binary: false,
  truncated: false,
  hunks: [hunk(0), hunk(1), hunk(2)],
});

beforeEach(() => {
  document.body.innerHTML = "";
  useRepo.setState({
    summary: {
      path: "/r",
      workdir: "/r",
      headBranch: "main",
      headOid: "c1",
      detached: false,
      unborn: false,
      isWorktree: false,
    },
    selectedFile: { path: "src/multi.ts", source: "commit" },
    fileDiff: multiHunkDiff(),
    diffLoading: false,
  });
  useUi.setState({
    diffMode: "unified",
    diffWholeFile: false,
    diffWhitespace: DiffWhitespace.None,
  });
});

describe("ReviewWorkspace hunk navigation", () => {
  it("steps through hunks with the toolbar buttons and wraps at the end", async () => {
    const { container } = render(<ReviewWorkspace />);
    const scroller = screen.getByTestId("review-unified-scroll");
    expect(container.textContent).not.toContain("hunk1line0");

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    expect(container.textContent).toContain("hunk0line0");

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("hunk1line0"));
    expect(scroller.scrollTop).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("hunk2line0"));

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("hunk0line0"));
    expect(scroller.scrollTop).toBeLessThan(100);
  });

  it("supports Alt+↑ / Alt+↓, starts backward from the last hunk, and ignores focused inputs", async () => {
    const { container } = render(<ReviewWorkspace />);
    const scroller = screen.getByTestId("review-unified-scroll");

    fireEvent.click(screen.getByRole("button", { name: "Previous difference" }));
    await waitFor(() => expect(container.textContent).toContain("hunk2line0"));
    const beforeInput = scroller.scrollTop;

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(input, { code: "ArrowDown", altKey: true });
    expect(scroller.scrollTop).toBe(beforeInput);
    expect(container.textContent).toContain("hunk2line0");

    fireEvent.keyDown(window, { code: "ArrowUp", altKey: true });
    await waitFor(() => expect(container.textContent).toContain("hunk1line0"));

    fireEvent.keyDown(window, { code: "ArrowUp", altKey: true });
    await waitFor(() => expect(container.textContent).toContain("hunk0line0"));
  });

  it("navigates hunks in split layout too", async () => {
    useUi.setState({ diffMode: "split" });
    const { container } = render(<ReviewWorkspace />);
    const scroller = screen.getByTestId("review-split-scroll");

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("hunk1line0"));
    expect(scroller.scrollTop).toBeGreaterThan(0);
  });

  it("steps between changed blocks in whole-file mode instead of always jumping to line 1", async () => {
    const lines: DiffLine[] = Array.from({ length: 240 }, (_, i) => {
      if (i === 5) {
        return { kind: "add", oldNo: null, newNo: i + 1, content: "wholeChangeFirst" };
      }
      if (i === 180) {
        return { kind: "add", oldNo: null, newNo: i + 1, content: "wholeChangeSecond" };
      }
      return { kind: "ctx", oldNo: i + 1, newNo: i + 1, content: `ctxLine${i}` };
    });
    useRepo.setState({
      fileDiff: {
        path: "src/whole.ts",
        status: "M",
        add: 2,
        del: 0,
        binary: false,
        truncated: false,
        wholeFile: true,
        hunks: [{ header: "@@ -1,240 +1,240 @@", lines }],
      },
    });
    useUi.setState({ diffWholeFile: true });

    const { container } = render(<ReviewWorkspace />);
    const scroller = screen.getByTestId("review-unified-scroll");
    expect(container.textContent).not.toContain("wholeChangeSecond");

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    expect(container.textContent).toContain("wholeChangeFirst");

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("wholeChangeSecond"));
    expect(scroller.scrollTop).toBeGreaterThan(0);
  });
});
