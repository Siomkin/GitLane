// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { FileDiff } from "@/lib/api";

const invokeMock = vi.hoisted(() => vi.fn());
const scrollToIndexMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 22,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 22,
        size: 22,
      })),
    measureElement: () => {},
    scrollToIndex: scrollToIndexMock,
  }),
}));

import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { InspectHeader } from "@/features/history-inspect/InspectHeader";
import { ReviewWorkspace } from "@/features/review/ReviewWorkspace";
import { VirtualUnifiedDiffBody } from "@/features/review/diff-view/VirtualUnifiedDiffBody";
import { UnifiedDiff } from "@/features/review/diff-view/UnifiedDiff";
import { SplitDiff } from "@/features/review/diff-view/SplitDiff";

const makeTwoHunkDiff = (gapSize: number): FileDiff => {
  const secondStart = 4 + gapSize;
  return {
    path: "src/sample.ts",
    status: "M",
    add: 2,
    del: 0,
    binary: false,
    truncated: false,
    wholeFile: false,
    newOid: "abc123",
    hunks: [
      {
        header: "@@ -1,3 +1,3 @@",
        lines: [
          { kind: "ctx", oldNo: 1, newNo: 1, content: "line 1" },
          { kind: "add", oldNo: null, newNo: 2, content: "added 2" },
          { kind: "ctx", oldNo: 2, newNo: 3, content: "line 3" },
        ],
      },
      {
        header: `@@ -${secondStart - 1},3 +${secondStart},3 @@`,
        lines: [
          { kind: "ctx", oldNo: secondStart - 1, newNo: secondStart, content: `line ${secondStart}` },
          { kind: "add", oldNo: null, newNo: secondStart + 1, content: `added ${secondStart + 1}` },
          { kind: "ctx", oldNo: secondStart, newNo: secondStart + 2, content: `line ${secondStart + 2}` },
        ],
      },
    ],
  };
};

const encodeFileLines = (count: number) => {
  const text = Array.from({ length: count }, (_, i) => `file_row_${i + 1}`).join("\n") + "\n";
  return btoa(text);
};

beforeEach(() => {
  invokeMock.mockReset();
  scrollToIndexMock.mockReset();
  invokeMock.mockResolvedValue(null);
  useUi.setState({ diffWhitespace: "none", diffWholeFile: false });
});

afterEach(() => {
  cleanup();
});

describe("Stepped context expansion in UnifiedDiff and SplitDiff", () => {
  it("expands a small gap (<= 40 lines) in one click and preserves hunk staging indices", async () => {
    const file = makeTwoHunkDiff(10); // lines 4..13 hidden (10 lines)
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: encodeFileLines(20), size: 300, truncated: false });
      }
      return Promise.resolve(null);
    });
    const onApply = vi.fn(async () => {});
    const onApplyLine = vi.fn(async () => {});

    render(
      <UnifiedDiff
        file={file}
        hunkAction={{ source: "unstaged", onApply, onApplyLine }}
        surface="work:unstaged"
        repoPath="/repo"
        contextSource="unstaged"
      />,
    );

    const fold = screen.getByTestId("context-fold-between:1");
    expect(fold).toHaveTextContent("10 hidden lines");
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));

    await waitFor(() => expect(screen.getByText("file_row_4")).toBeInTheDocument());
    expect(screen.getByText("file_row_13")).toBeInTheDocument();
    expect(screen.queryByTestId("context-fold-between:1")).toBeNull();

    // Staging the second hunk must still pass hunkIndex = 1 (unchanged by spliced context rows).
    const stageButtons = screen.getAllByRole("button", { name: "Stage hunk" });
    fireEvent.click(stageButtons[1]);
    expect(onApply).toHaveBeenCalledWith(1, file.hunks[1].header, expect.any(String));
  });

  it.each([
    ["unified", UnifiedDiff, 1],
    ["split", SplitDiff, 2],
  ] as const)("colours expanded lines by the file's language (%s)", async (_name, View, copies) => {
    const comment = "# note: it is fine"; // one token in YAML, several in the generic tokenizer
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(
        cmd === "read_binary_blob"
          ? { base64: btoa(`${comment}\n`.repeat(20)), size: 300, truncated: false }
          : null,
      ),
    );
    render(
      <View
        file={{ ...makeTwoHunkDiff(1), path: "config.yml" }}
        hunkAction={null}
        surface="test"
        repoPath="/repo"
        contextSource="unstaged"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(screen.getAllByText(comment)).toHaveLength(copies));
  });

  it("expands a large gap (> 40 lines) in 20-line steps with scroll anchoring on upward expand in SplitDiff", async () => {
    const file = makeTwoHunkDiff(60); // lines 4..63 hidden (60 lines)
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: encodeFileLines(80), size: 1200, truncated: false });
      }
      return Promise.resolve(null);
    });

    render(
      <SplitDiff
        file={file}
        hunkAction={null}
        surface="commit:c1"
        repoPath="/repo"
        contextSource="commit"
      />,
    );

    const scrollEl = screen.getByTestId("review-split-scroll");
    scrollEl.scrollTop = 100;

    expect(screen.getByTestId("context-fold-between:1")).toHaveTextContent("60 hidden lines");
    fireEvent.click(screen.getByRole("button", { name: "↓ Show 20" }));

    await waitFor(() => expect(screen.getAllByText("file_row_4").length).toBeGreaterThan(0));
    const betweenFold = screen.getByTestId("context-fold-between:1");
    expect(betweenFold).toHaveTextContent("40 hidden lines");
    // Now remaining is 40 (<= SHOW_ALL_THRESHOLD), so it transitions to "Show all".
    expect(within(betweenFold).getByRole("button", { name: "Show all" })).toBeInTheDocument();
    // Loading the 80-line file also revealed the bottom gap (14 trailing lines).
    expect(screen.getByTestId("context-fold-bottom")).toHaveTextContent("14 hidden lines");
    expect(scrollEl.scrollTop).toBe(100);
  });

  it("anchors scrollTop when clicking ↑ Show 20 on a large gap", async () => {
    const file = makeTwoHunkDiff(65); // lines 4..68 hidden (65 lines)
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: encodeFileLines(85), size: 1300, truncated: false });
      }
      return Promise.resolve(null);
    });

    render(
      <UnifiedDiff
        file={file}
        hunkAction={null}
        surface="commit:c1"
        repoPath="/repo"
        contextSource="commit"
      />,
    );

    const scrollEl = screen.getByTestId("review-unified-scroll");
    scrollEl.scrollTop = 200;

    fireEvent.click(screen.getByRole("button", { name: "↑ Show 20" }));

    await waitFor(() => expect(screen.getByText("file_row_68")).toBeInTheDocument());
    expect(screen.getByTestId("context-fold-between:1")).toHaveTextContent("45 hidden lines");
    // 20 rows inserted above the hunk below (rowHeight 22px) -> scrollTop shifted by +440px.
    expect(scrollEl.scrollTop).toBe(200 + 20 * 22);
  });

  it("suppresses trailing context expansion when file.truncated is true", async () => {
    const file: FileDiff = { ...makeTwoHunkDiff(10), truncated: true, newLineCount: 200 };
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: encodeFileLines(200), size: 3000, truncated: false });
      }
      return Promise.resolve(null);
    });

    render(
      <UnifiedDiff
        file={file}
        hunkAction={null}
        surface="commit:c1"
        repoPath="/repo"
        contextSource="commit"
      />,
    );

    expect(screen.queryByTestId("context-fold-bottom")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(screen.getByText("file_row_4")).toBeInTheDocument());
    // Still no trailing gap after fileLines loads because the diff is truncated.
    expect(screen.queryByTestId("context-fold-bottom")).toBeNull();
  });

  it("exposes trailing context on initial render for a first-line-only edit via newLineCount", async () => {
    const file: FileDiff = {
      path: "src/long.ts",
      status: "M",
      add: 1,
      del: 1,
      binary: false,
      truncated: false,
      wholeFile: false,
      newOid: "def456",
      newLineCount: 500,
      hunks: [
        {
          header: "@@ -1,5 +1,5 @@",
          lines: [
            { kind: "ctx", oldNo: 1, newNo: 1, content: "line 1" },
            { kind: "del", oldNo: 2, newNo: null, content: "old 2" },
            { kind: "add", oldNo: null, newNo: 2, content: "new 2" },
            { kind: "ctx", oldNo: 3, newNo: 3, content: "line 3" },
            { kind: "ctx", oldNo: 4, newNo: 4, content: "line 4" },
            { kind: "ctx", oldNo: 5, newNo: 5, content: "line 5" },
          ],
        },
      ],
    };
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: encodeFileLines(500), size: 8000, truncated: false });
      }
      return Promise.resolve(null);
    });

    render(
      <UnifiedDiff
        file={file}
        hunkAction={null}
        surface="commit:c1"
        repoPath="/repo"
        contextSource="commit"
      />,
    );

    const bottomFold = screen.getByTestId("context-fold-bottom");
    expect(bottomFold).toHaveTextContent("495 hidden lines");
    fireEvent.click(within(bottomFold).getByRole("button", { name: "↓ Show 20" }));
    await waitFor(() => expect(screen.getByText("file_row_6")).toBeInTheDocument());
    expect(screen.getByTestId("context-fold-bottom")).toHaveTextContent("475 hidden lines");
  });

  it("shows an unavailable notice and stops retrying when blob exceeds 2 MiB", async () => {
    const file = makeTwoHunkDiff(10);
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: undefined, size: 5 * 1024 * 1024, truncated: true });
      }
      return Promise.resolve(null);
    });

    render(
      <UnifiedDiff
        file={file}
        hunkAction={null}
        surface="commit:c1"
        repoPath="/repo"
        contextSource="commit"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() =>
      expect(screen.getByText("File is too large to expand context inline.")).toBeInTheDocument(),
    );
    expect(screen.queryByRole("button", { name: "Show all" })).toBeNull();
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it("supports context expansion in VirtualUnifiedDiffBody and hides Full file toggle in InspectHeader for binary diffs", async () => {
    const file = makeTwoHunkDiff(10);
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: encodeFileLines(20), size: 300, truncated: false });
      }
      return Promise.resolve(null);
    });

    const { rerender } = render(
      <>
        <InspectHeader mode="compare" title="Compare" isBinary={false} onBack={() => {}} />
        <VirtualUnifiedDiffBody
          hunks={file.hunks}
          file={file}
          repoPath="/repo"
          contextSource="commit"
          testId="inspect-diff-scroll"
        />
      </>,
    );

    expect(screen.getByRole("button", { name: "Full file" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(screen.getByText("file_row_4")).toBeInTheDocument());

    rerender(<InspectHeader mode="compare" title="Compare" isBinary={true} onBack={() => {}} />);
    expect(screen.queryByRole("button", { name: "Full file" })).toBeNull();
  });

  it("reads context from the working tree by path for WIP + commit WorkingUnion diffs", async () => {
    const file = makeTwoHunkDiff(10);
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: encodeFileLines(20), size: 300, truncated: false });
      }
      return Promise.resolve(null);
    });
    useUi.setState({ diffMode: "unified", changesView: "staging", diffWhitespace: "none", diffWholeFile: false });
    useRepo.setState({
      summary: {
        path: "/repo",
        workdir: "/repo",
        headBranch: "main",
        headOid: "c1",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
      wipSelected: true,
      selectedCommit: "c1",
      selectedCommits: ["c1"],
      selectionDiff: { commits: ["c1"], files: [], workingBase: "c0", loading: false, error: null },
      selectedFile: { path: "src/sample.ts", source: "commit" },
      fileDiff: file,
      diffLoading: false,
    });

    render(<ReviewWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(screen.getByText("file_row_4")).toBeInTheDocument());
    expect(invokeMock).toHaveBeenCalledWith("read_binary_blob", {
      path: "/repo",
      oid: null,
      file: "src/sample.ts",
      maxBytes: 2 * 1024 * 1024,
    });
  });

  it("expands context for composed non-contiguous selections via selection_diff_file(wholeFile: true)", async () => {
    const baseDiff = makeTwoHunkDiff(10);
    const composedDiff: FileDiff = { ...baseDiff, newOid: undefined, newLineCount: 20 };
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "selection_diff_file") {
        return Promise.resolve({
          ...composedDiff,
          wholeFile: true,
          hunks: [
            {
              header: "@@ -1,20 +1,20 @@",
              lines: Array.from({ length: 20 }, (_, i) => ({
                kind: "ctx" as const,
                oldNo: i + 1,
                newNo: i + 1,
                content: `composed_row_${i + 1}`,
              })),
            },
          ],
        });
      }
      return Promise.resolve(null);
    });

    render(
      <UnifiedDiff
        file={composedDiff}
        hunkAction={null}
        surface="selection:c1,c3"
        repoPath="/repo"
        contextSource={{ kind: "selection", commits: ["c1", "c3"], whitespace: "none" }}
      />,
    );

    const betweenFold = screen.getByTestId("context-fold-between:1");
    fireEvent.click(within(betweenFold).getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(screen.getByText("composed_row_4")).toBeInTheDocument());
    expect(invokeMock).toHaveBeenCalledWith("selection_diff_file", {
      path: "/repo",
      oids: ["c1", "c3"],
      file: "src/sample.ts",
      full: false,
      whitespace: "none",
      wholeFile: true,
    });
  });

  it("discards a delayed blob response after the diff refreshes without shifting scrollTop", async () => {
    let resolveStale!: (value: { base64: string; size: number; truncated: boolean }) => void;
    invokeMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStale = resolve;
        }),
    );

    const fileV1 = makeTwoHunkDiff(65);
    const fileV2: FileDiff = { ...makeTwoHunkDiff(65), newOid: "newer-oid" };

    const { rerender } = render(
      <UnifiedDiff
        file={fileV1}
        hunkAction={null}
        surface="work:unstaged"
        repoPath="/repo"
        contextSource="unstaged"
      />,
    );

    const scrollEl = screen.getByTestId("review-unified-scroll");
    scrollEl.scrollTop = 150;
    fireEvent.click(screen.getByRole("button", { name: "↑ Show 20" }));

    // Refresh lands with a new diff identity before the first read resolves.
    rerender(
      <UnifiedDiff
        file={fileV2}
        hunkAction={null}
        surface="work:unstaged"
        repoPath="/repo"
        contextSource="unstaged"
      />,
    );

    resolveStale({ base64: encodeFileLines(85), size: 1300, truncated: false });
    await new Promise((r) => setTimeout(r, 10));

    expect(screen.queryByText("file_row_68")).toBeNull();
    expect(screen.getByTestId("context-fold-between:1")).toHaveTextContent("65 hidden lines");
    expect(scrollEl.scrollTop).toBe(150);
  });

  it("keeps staged context reading from the staged blob OID even when WorkingUnion is active in the graph", async () => {
    const file = makeTwoHunkDiff(10);
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: encodeFileLines(20), size: 300, truncated: false });
      }
      return Promise.resolve(null);
    });
    useUi.setState({ diffMode: "unified", changesView: "staging", diffWhitespace: "none", diffWholeFile: false });
    useRepo.setState({
      summary: {
        path: "/repo",
        workdir: "/repo",
        headBranch: "main",
        headOid: "c1",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
      wipSelected: true,
      selectedCommit: "c1",
      selectedCommits: ["c1"],
      selectionDiff: { commits: ["c1"], files: [], workingBase: "c0", loading: false, error: null },
      selectedFile: { path: "src/sample.ts", source: "staged" },
      fileDiff: file,
      diffLoading: false,
    });

    render(<ReviewWorkspace />);
    // Opening lands once on the first change; expanding context must not repeat it.
    expect(scrollToIndexMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(screen.getByText("file_row_4")).toBeInTheDocument());
    expect(scrollToIndexMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("read_binary_blob", {
      path: "/repo",
      oid: "abc123",
      file: null,
      maxBytes: 2 * 1024 * 1024,
    });
  });

  it("does not re-center Include focus when context expansion shifts the focused row index", async () => {
    const file = makeTwoHunkDiff(10);
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: encodeFileLines(20), size: 300, truncated: false });
      }
      return Promise.resolve(null);
    });

    render(
      <UnifiedDiff
        file={file}
        hunkAction={null}
        surface="work:unstaged"
        repoPath="/repo"
        contextSource="unstaged"
        focus={{ hunkIndex: 1, lineIndex: 1 }}
      />,
    );

    expect(scrollToIndexMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(screen.getByText("file_row_4")).toBeInTheDocument());
    // Expanding the gap above hunk 1 shifted focusIndex, but must NOT re-trigger scrollToIndex.
    expect(scrollToIndexMock).toHaveBeenCalledTimes(1);
  });

  it("queues rapid clicks on two different gaps while the first blob read is pending", async () => {
    let resolveBlob!: (value: { base64: string; size: number; truncated: boolean }) => void;
    invokeMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveBlob = resolve;
        }),
    );

    const file: FileDiff = {
      ...makeTwoHunkDiff(10),
      newLineCount: 25,
    };

    render(
      <UnifiedDiff
        file={file}
        hunkAction={null}
        surface="commit:c1"
        repoPath="/repo"
        contextSource="commit"
      />,
    );

    const betweenFold = screen.getByTestId("context-fold-between:1");
    const bottomFold = screen.getByTestId("context-fold-bottom");
    fireEvent.click(within(betweenFold).getByRole("button", { name: "Show all" }));
    fireEvent.click(within(bottomFold).getByRole("button", { name: "Show all" }));

    expect(invokeMock).toHaveBeenCalledTimes(1);
    resolveBlob({ base64: encodeFileLines(25), size: 400, truncated: false });

    await waitFor(() => expect(screen.getByText("file_row_4")).toBeInTheDocument());
    expect(screen.getByText("file_row_25")).toBeInTheDocument();
  });

  it("renders expanded rows with gutter and stable focus in SplitDiff", async () => {
    const file = makeTwoHunkDiff(10);
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "read_binary_blob") {
        return Promise.resolve({ base64: encodeFileLines(20), size: 300, truncated: false });
      }
      return Promise.resolve(null);
    });

    render(
      <SplitDiff
        file={file}
        hunkAction={null}
        surface="work:unstaged"
        repoPath="/repo"
        contextSource="unstaged"
        gutter={() => <span data-testid="gutter-cell" />}
        focus={{ hunkIndex: 1, lineIndex: 1 }}
      />,
    );

    expect(scrollToIndexMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() => expect(screen.getAllByText("file_row_4").length).toBeGreaterThan(0));
    expect(scrollToIndexMock).toHaveBeenCalledTimes(1);
  });
});
