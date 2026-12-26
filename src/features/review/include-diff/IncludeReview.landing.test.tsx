import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
const scrollToIndexMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
// Every row renders, and each scroll request is recorded by row index.
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 22,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({ index, key: index, start: index * 22, size: 22 })),
    measureElement: () => {},
    scrollToIndex: scrollToIndexMock,
  }),
}));

import type { DiffLine, Difference, FileChange, FileDifferences } from "@/lib/api";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { DiffWhitespace } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { emptyIpcInvoke } from "@/test/ipcFixtures";
import { summary } from "@/test/repoFixtures";
import { ReviewWorkspace } from "@/features/review/ReviewWorkspace";

/** `path` with one-line changes "one" and "two", pushed down by `shift` lines. */
const fileDifferences = (path: string, { shift = 0, split = true, wholeFile = true } = {}): FileDifferences => {
  const at = [3 + shift, 8 + shift];
  const lines = Array.from({ length: 12 + shift }, (_, i): DiffLine => {
    const change = at.indexOf(i);
    return change < 0
      ? { kind: "ctx", oldNo: i + 1, newNo: i + 1, content: `${path} ctx${i}` }
      : { kind: "add", oldNo: null, newNo: i + 1, content: `${path} ${change ? "two" : "one"}` };
  });
  return {
    diff: {
      path,
      status: "M",
      add: 2,
      del: 0,
      binary: false,
      truncated: false,
      hunks: [{ header: "@@ -1,12 +1,12 @@", lines }],
    },
    differences: split
      ? at.map((line): Difference => ({
          hunkIndex: 0,
          lineStart: line,
          lineEnd: line,
          inclusion: "excluded",
          stage: [],
          unstage: [],
        }))
      : [],
    wholeFile,
  };
};

let reply: (file: string) => FileDifferences;
const file = (path: string): FileChange => ({ path, status: "M", add: 1, del: 1, binary: false });
const changes = () => ({
  staged: [],
  unstaged: [file("a.ts"), file("b.ts")],
  conflicted: [],
  advanced: emptyAdvancedState,
});

beforeEach(() => {
  scrollToIndexMock.mockReset();
  reply = (path) => fileDifferences(path);
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (cmd: string, args?: { file: string }) =>
    cmd === "working_file_differences" ? reply(args!.file) : emptyIpcInvoke(cmd),
  );
  useRepo.setState({
    summary,
    changes: changes(),
    selectedFile: { path: "a.ts", source: "unstaged" },
    fileDiff: null,
    diffLoading: false,
  });
  useUi.setState({
    changesView: "include",
    confirm: null,
    diffMode: "unified",
    diffWholeFile: true,
    diffWhitespace: DiffWhitespace.None,
  });
});

const open = () => render(<ReviewWorkspace onBack={() => {}} />);
const press = (code: string) => fireEvent.keyDown(window, { code, altKey: true });
/** Wait for scroll request number `count` and check which row it centered. */
const expectScroll = async (count: number, text: string) => {
  await waitFor(() => expect(scrollToIndexMock).toHaveBeenCalledTimes(count));
  const index = scrollToIndexMock.mock.lastCall![0];
  expect(document.querySelector(`[data-index="${index}"]`)).toHaveTextContent(text);
};

describe("IncludeReview landing", () => {
  it("opens on the first difference, and a step back into a file lands on its last", async () => {
    open();
    await expectScroll(1, "a.ts one");
    press("ArrowDown");
    await expectScroll(2, "a.ts two");
    press("ArrowDown");
    await expectScroll(3, "b.ts one");
    press("ArrowUp");
    await expectScroll(4, "a.ts two");
    press("ArrowRight");
    await expectScroll(5, "b.ts one");
  });

  it("lands on the first difference again after A → B → A from the file list", async () => {
    open();
    await expectScroll(1, "a.ts one");
    press("ArrowDown");
    await expectScroll(2, "a.ts two");
    act(() => void useRepo.getState().selectFile("b.ts", "unstaged"));
    await expectScroll(3, "b.ts one");
    act(() => void useRepo.getState().selectFile("a.ts", "unstaged"));
    await expectScroll(4, "a.ts one");
  });

  it("lands and steps when the diff has no include differences", async () => {
    reply = (path) => fileDifferences(path, { split: false });
    open();
    await expectScroll(1, "a.ts one");
    act(() => useUi.setState({ diffWhitespace: DiffWhitespace.All }));
    await expectScroll(2, "a.ts one");
    press("ArrowDown");
    await expectScroll(3, "a.ts two");
    press("ArrowDown");
    await expectScroll(4, "b.ts one");
    press("ArrowUp");
    await expectScroll(5, "a.ts two");
  });

  it("does not scroll when a refresh shifts or removes differences", async () => {
    open();
    await expectScroll(1, "a.ts one");
    press("ArrowDown");
    await expectScroll(2, "a.ts two");

    reply = (path) => fileDifferences(path, { shift: 2 });
    act(() => useRepo.setState({ changes: changes() }));
    await waitFor(() => expect(document.body.textContent).toContain("a.ts ctx13"));
    expect(scrollToIndexMock).toHaveBeenCalledTimes(2);

    reply = (path) => {
      const data = fileDifferences(path);
      return { ...data, differences: data.differences.slice(0, 1) };
    };
    act(() => useRepo.setState({ changes: changes() }));
    await screen.findByText(/1 difference/);
    expect(scrollToIndexMock).toHaveBeenCalledTimes(2);
    // The position fell back to the one that is left, so the next step leaves the file.
    press("ArrowDown");
    await expectScroll(3, "b.ts one");
  });

  /** Refresh a.ts so that it holds the first `count` of four differences. */
  const refreshTo = async (count: number) => {
    reply = (path) => {
      const data = fileDifferences(path);
      const at = [3, 8, 10, 11].slice(0, count);
      return { ...data, differences: at.map((line) => ({ ...data.differences[0], lineStart: line, lineEnd: line })) };
    };
    act(() => useRepo.setState({ changes: changes() }));
    await screen.findByText(new RegExp(`^${count} difference`));
  };

  it("visits a difference appended after stepping back into the file", async () => {
    open();
    await expectScroll(1, "a.ts one");
    press("ArrowRight");
    await expectScroll(2, "b.ts one");
    press("ArrowUp");
    await expectScroll(3, "a.ts two");

    await refreshTo(3);
    expect(scrollToIndexMock).toHaveBeenCalledTimes(3);
    press("ArrowDown");
    await expectScroll(4, "a.ts ctx10");
  });

  it("stays on the clamped difference when differences come back, and through a failed read", async () => {
    open();
    await expectScroll(1, "a.ts one");
    await refreshTo(4);
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");
    await refreshTo(2);
    await refreshTo(4);

    reply = () => {
      throw new Error("read failed");
    };
    act(() => useRepo.setState({ changes: changes() }));
    await screen.findByText(/read failed/);
    await refreshTo(4);
    scrollToIndexMock.mockClear();
    press("ArrowDown");
    await expectScroll(1, "a.ts ctx10");
  });
});

describe("IncludeReview difference controls", () => {
  it("offers discard on an unstaged difference only, and asks before discarding", async () => {
    const data = fileDifferences("a.ts");
    data.differences[1].inclusion = "included";
    reply = () => data;
    open();
    expect(await screen.findByText("2 differences, 1 staged")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Stage this difference" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Unstage this difference" })).toBeChecked();

    const [unstaged, staged] = screen.getAllByRole("button", { name: "Discard this difference" });
    expect(staged).toBeDisabled();
    expect(staged).toHaveAttribute("title", "Unstage this difference before discarding it");
    fireEvent.click(unstaged);
    expect(useUi.getState().confirm).toMatchObject({ danger: true });
    expect(invokeMock).not.toHaveBeenCalledWith("revert_line_range", expect.anything());
  });

  /** Two hunks: the first holds two differences, the second one. */
  const twoHunks = (first: Difference["inclusion"], second: Difference["inclusion"]) => {
    const { diff } = fileDifferences("a.ts");
    const range = (hunkIndex: number, lineStart: number) => ({
      hunkIndex,
      lineStart,
      expected: [diff.hunks[0].lines[lineStart]],
    });
    const at = (hunkIndex: number, lineStart: number, inclusion: Difference["inclusion"]): Difference => ({
      hunkIndex,
      lineStart,
      lineEnd: lineStart,
      inclusion,
      stage: inclusion === "included" ? [] : [range(hunkIndex, lineStart)],
      unstage: inclusion === "excluded" ? [] : [range(hunkIndex, lineStart)],
    });
    const data: FileDifferences = {
      diff: { ...diff, hunks: [diff.hunks[0], { ...diff.hunks[0], header: "@@ -40,12 +40,12 @@" }] },
      differences: [at(0, 3, first), at(0, 8, second), at(1, 3, "excluded")],
      wholeFile: false,
    };
    useUi.setState({ diffWholeFile: false });
    reply = () => data;
    return data.differences;
  };

  it("stages the rest of a partly staged hunk, and will not discard it", async () => {
    const [, second] = twoHunks("included", "excluded");
    open();
    const [discard] = await screen.findAllByRole("button", { name: "Discard hunk" });
    expect(discard).toBeDisabled();
    expect(discard).toHaveAttribute("title", "Part of this hunk is staged; unstage it before discarding");

    fireEvent.click(screen.getAllByRole("button", { name: "Stage hunk" })[0]);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("apply_line_range", {
        path: summary.path,
        request: { file: "a.ts", staged: false, ranges: second.stage },
      }),
    );
  });

  it("unstages a fully staged hunk, which has no discard", async () => {
    const [first, second] = twoHunks("included", "included");
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Unstage hunk" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("apply_line_range", {
        path: summary.path,
        request: { file: "a.ts", staged: true, ranges: [...first.unstage, ...second.unstage] },
      }),
    );
    // Only the other hunk's.
    expect(screen.getAllByRole("button", { name: "Discard hunk" })).toHaveLength(1);
  });

  it("discards every difference of one hunk, after confirming", async () => {
    const [first, second] = twoHunks("excluded", "excluded");
    open();
    fireEvent.click((await screen.findAllByRole("button", { name: "Discard hunk" }))[0]);
    expect(invokeMock).not.toHaveBeenCalledWith("revert_line_range", expect.anything());
    act(() => useUi.getState().confirm!.onConfirm());
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("revert_line_range", {
        path: summary.path,
        request: { file: "a.ts", staged: false, ranges: [...first.stage, ...second.stage] },
      }),
    );
  });

  it("offers no hunk buttons when the file can only be staged whole", async () => {
    twoHunks("excluded", "excluded");
    const whole = { ...reply("a.ts"), differences: [] };
    reply = () => whole;
    open();
    expect(await screen.findByText(/@@ -40,12/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /hunk$/ })).not.toBeInTheDocument();
  });
});
