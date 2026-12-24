import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
      // Browsers fire these after the call returns, so never during a React commit.
      queueMicrotask(() => {
        this.dispatchEvent(new Event("scroll"));
        this.dispatchEvent(new Event("scrollend"));
      });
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

  it.each(["unified", "split"] as const)("labels the current hunk by navigation, not scrolling (%s)", async (diffMode) => {
    useUi.setState({ diffMode });
    render(<ReviewWorkspace />);
    expect(screen.getByText("Hunk 1 of 3")).toBeInTheDocument();
    expect(screen.getByText("1 / 3")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    const label = await screen.findByText("Hunk 2 of 3");
    expect(label.className).toContain("var(--accent)");
    expect(label.parentElement?.className).not.toMatch(/violet|accent/);
    expect(screen.queryByText("Hunk 1 of 3")).toBeNull();

    const scroller = screen.getByTestId(`review-${diffMode}-scroll`);
    const at = scroller.scrollTop;
    scrollToTop(scroller);
    await waitFor(() => expect(screen.queryByText("Hunk 2 of 3")).toBeNull());
    expect(screen.queryByText("Hunk 1 of 3")).toBeNull();
    scroller.scrollTop = at;
    fireEvent.scroll(scroller);
    expect(await screen.findByText("Hunk 2 of 3")).toBeInTheDocument();
  });

  it("navigates hunks in split layout too", async () => {
    useUi.setState({ diffMode: "split" });
    const { container } = render(<ReviewWorkspace />);
    const scroller = screen.getByTestId("review-split-scroll");

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("hunk1line0"));
    expect(scroller.scrollTop).toBeGreaterThan(0);
  });

  /** 600 lines whose only changes sit at 300 and 500, `shift` lines lower. */
  const wholeDiff = (shift = 0): FileDiff => ({
    path: "src/multi.ts",
    status: "M",
    add: 2,
    del: 0,
    binary: false,
    truncated: false,
    wholeFile: true,
    hunks: [
      {
        header: "@@ -1,600 +1,600 @@",
        lines: Array.from({ length: 600 + shift }, (_, i): DiffLine => {
          if (i === 300 + shift) return { kind: "add", oldNo: null, newNo: i + 1, content: "wholeChangeFirst" };
          if (i === 500 + shift) return { kind: "add", oldNo: null, newNo: i + 1, content: "wholeChangeSecond" };
          return { kind: "ctx", oldNo: i + 1, newNo: i + 1, content: `ctxLine${i}.` };
        }),
      },
    ],
  });
  const scrollToTop = (scroller: HTMLElement) => {
    scroller.scrollTop = 0;
    fireEvent.scroll(scroller);
  };

  it.each(["unified", "split"] as const)(
    "opens a whole file on its first change and steps to the second (%s)",
    async (diffMode) => {
      useRepo.setState({ fileDiff: wholeDiff() });
      useUi.setState({ diffWholeFile: true, diffMode });
      const { container } = render(<ReviewWorkspace />);
      await waitFor(() => expect(container.textContent).toContain("wholeChangeFirst"));
      expect(container.textContent).not.toContain("ctxLine0.");
      expect(document.body).toHaveFocus();

      fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
      await waitFor(() => expect(container.textContent).toContain("wholeChangeSecond"));
      const label = screen.getByText("Change 2 of 2");
      expect(label.className).toContain("var(--accent)");
      expect(label.parentElement).toHaveClass("select-none"); // stays out of copied code
      expect(screen.queryByText("@@ -1,600 +1,600 @@")).toBeNull();
    },
  );

  it("lands again after a display-mode toggle and after a repo tab switch", async () => {
    const { container } = render(<ReviewWorkspace />);
    act(() => {
      useUi.setState({ diffWholeFile: true });
      useRepo.setState({ fileDiff: null, diffLoading: true });
    });
    act(() => useRepo.setState({ fileDiff: wholeDiff(), diffLoading: false }));
    await waitFor(() => expect(container.textContent).toContain("wholeChangeFirst"));

    scrollToTop(screen.getByTestId("review-unified-scroll"));
    await waitFor(() => expect(container.textContent).not.toContain("wholeChangeFirst"));
    act(() => useRepo.setState((s) => ({ summary: { ...s.summary!, path: "/other" } })));
    await waitFor(() => expect(container.textContent).toContain("wholeChangeFirst"));
  });

  it("stays put when a background refresh shifts the first change", async () => {
    useRepo.setState({ fileDiff: wholeDiff() });
    useUi.setState({ diffWholeFile: true });
    const { container } = render(<ReviewWorkspace />);
    await waitFor(() => expect(container.textContent).toContain("wholeChangeFirst"));
    const scroller = screen.getByTestId("review-unified-scroll");
    scrollToTop(scroller);
    await waitFor(() => expect(container.textContent).toContain("ctxLine0."));

    act(() => useRepo.setState({ fileDiff: wholeDiff(2) }));
    expect(scroller.scrollTop).toBe(0);
    expect(container.textContent).not.toContain("wholeChangeFirst");
  });

  it("does not scroll a diff without changed lines", () => {
    const diff = wholeDiff();
    diff.hunks[0].lines = diff.hunks[0].lines.filter((line) => line.kind === "ctx");
    useRepo.setState({ fileDiff: diff });
    useUi.setState({ diffWholeFile: true });
    render(<ReviewWorkspace />);
    expect(screen.getByTestId("review-unified-scroll").scrollTop).toBe(0);
  });
});
