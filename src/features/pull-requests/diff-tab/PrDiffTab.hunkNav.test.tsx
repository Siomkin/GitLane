import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedPrResource } from "@/test/prResources";
import { PR_RESOURCE } from "@/store/pullsResource";
import type { PrAuthor, PrDetail } from "@/lib/prs";
import type { DiffHunk, FileDiff } from "@/lib/api/git";
import { PrDiffTab } from "./PrDiffTab";

const author: PrAuthor = { name: "Alex Smith", login: "alexsmith", initials: "AS" };

function makePr(over: Partial<PrDetail> = {}): PrDetail {
  return {
    num: 42,
    state: "open",
    draft: false,
    title: "feat: thing",
    branch: "feat/thing",
    headOid: "",
    base: "develop",
    author,
    age: "2h",
    updatedAt: "2026-01-01T00:00:00Z",
    add: 300,
    del: 0,
    changedFiles: 2,
    files: [],
    comments: 0,
    body: "",
    url: "https://github.com/x/y/pull/42",
    commentList: [],
    mergeable: "MERGEABLE",
    reviewers: [],
    assignees: [],
    labels: [],
    milestone: null,
    commits: [],
    participants: [author],
    ...over,
  };
}

const hunk = (file: string, index: number): DiffHunk => ({
  header: `@@ -${index * 1000 + 1},100 +${index * 1000 + 1},100 @@ ${file}`,
  lines: Array.from({ length: 100 }, (_, i) => ({
    kind: "add" as const,
    oldNo: null,
    newNo: index * 1000 + i + 1,
    content: `${file} hunk${index} line${i}`,
  })),
});

const fileDiff = (path: string): FileDiff => ({
  path,
  status: "M",
  add: 300,
  del: 0,
  binary: false,
  truncated: false,
  hunks: [hunk(path, 0), hunk(path, 1), hunk(path, 2)],
});

let scrollToSpy: ReturnType<typeof vi.spyOn>;
let scrollHeightSpy: ReturnType<typeof vi.spyOn>;
let clientHeightSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  scrollHeightSpy = vi
    .spyOn(HTMLElement.prototype, "scrollHeight", "get")
    .mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute("data-testid") !== "pr-diff-scroll") return 0;
      return Number.parseFloat((this.lastElementChild as HTMLElement | null)?.style.height ?? "0");
    });
  clientHeightSpy = vi
    .spyOn(HTMLElement.prototype, "clientHeight", "get")
    .mockImplementation(function (this: HTMLElement) {
      return this.getAttribute("data-testid") === "pr-diff-scroll" ? 800 : 0;
    });
  scrollToSpy = vi
    .spyOn(HTMLElement.prototype, "scrollTo")
    .mockImplementation(function (this: HTMLElement, options?: ScrollToOptions | number, y?: number) {
      this.scrollTop = typeof options === "number" ? (y ?? 0) : (options?.top ?? this.scrollTop);
      // Browsers fire this after the call returns, so never during a React commit.
      queueMicrotask(() => {
        this.dispatchEvent(new Event("scroll"));
      });
    } as never);
  seedPrResource(PR_RESOURCE.Diff, {
    data: { 42: [fileDiff("src/a.ts"), fileDiff("src/b.ts")] },
    errors: {},
  });
});

afterEach(() => {
  scrollToSpy.mockRestore();
  scrollHeightSpy.mockRestore();
  clientHeightSpy.mockRestore();
});

describe("PrDiffTab hunk navigation", () => {
  it("steps through hunks across files and wraps with buttons and keyboard", async () => {
    const { container } = render(<PrDiffTab pr={makePr()} />);

    expect(screen.getByRole("toolbar", { name: "Difference navigation" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous difference" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(scrollToSpy).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => {
      const last = scrollToSpy.mock.calls.at(-1)?.[0] as ScrollToOptions | undefined;
      expect(last?.top).toBeGreaterThan(0);
    });

    fireEvent.keyDown(window, { code: "ArrowDown", altKey: true });
    await waitFor(() => expect(container.textContent).toContain("src/a.ts hunk2 line0"));

    fireEvent.keyDown(window, { code: "ArrowUp", altKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Previous difference" }));
    await waitFor(() => {
      const last = scrollToSpy.mock.calls.at(-1)?.[0] as ScrollToOptions | undefined;
      expect(last?.top).toBeLessThanOrEqual(0);
    });
    expect(screen.getByText("1 / 6")).toBeInTheDocument();
  });

  it("resets position when PR diffs refresh and hides the toolbar when there are no hunks", async () => {
    render(<PrDiffTab pr={makePr()} />);

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    expect(screen.getByText("2 / 6")).toBeInTheDocument();

    // Refreshing the same PR replaces the diffs array reference.
    seedPrResource(PR_RESOURCE.Diff, {
      data: { 42: [fileDiff("src/a.ts"), fileDiff("src/b.ts")] },
      errors: {},
    });
    await waitFor(() => expect(screen.getByText("– / 6")).toBeInTheDocument());

    // Binary-only PR diff has zero hunk rows, so the toolbar stays hidden.
    seedPrResource(PR_RESOURCE.Diff, {
      data: { 42: [{ ...fileDiff("logo.png"), binary: true, hunks: [] }] },
      errors: {},
    });
    await waitFor(() =>
      expect(screen.queryByRole("toolbar", { name: "Difference navigation" })).not.toBeInTheDocument(),
    );
  });
});
