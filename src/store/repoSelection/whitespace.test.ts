import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { invoke } from "@tauri-apps/api/core";
import type { FileDiff } from "@/lib/api";
import { DiffWhitespace } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";

const invokeMock = vi.mocked(invoke);

const diffFor = (content: string, truncated = false): FileDiff => ({
  path: "src/app.ts",
  status: "M",
  add: 1,
  del: 1,
  binary: false,
  truncated,
  hunks: [
    {
      header: "@@ -1 +1 @@",
      lines: [{ kind: "add", oldNo: null, newNo: 1, content }],
    },
  ],
});

const summary = {
  path: "/repo",
  workdir: "/repo",
  headBranch: "main",
  headOid: "c1",
  detached: false,
  unborn: false,
  isWorktree: false,
};

const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  invokeMock.mockReset();
  useUi.setState({ diffWhitespace: DiffWhitespace.None });
  useRepo.setState({
    summary,
    selectedCommit: null,
    selectedCommits: [],
    selectionDiff: null,
    wipSelected: false,
    selectedFile: null,
    fileDiff: null,
    diffLoading: false,
    compare: null,
    fileHistory: null,
    error: null,
  });
});

afterEach(() => {
  useUi.setState({ diffWhitespace: DiffWhitespace.None });
});

describe("setDiffWhitespace — store refetch and stale-response guards", () => {
  it("refetches an open selectedFile while preserving expanded full state", async () => {
    invokeMock.mockResolvedValue(diffFor("filtered", false));
    useRepo.setState({
      selectedFile: { path: "src/app.ts", source: "unstaged" },
      fileDiff: diffFor("raw", false),
    });

    useRepo.getState().setDiffWhitespace(DiffWhitespace.All);
    await flushMicrotasks();

    expect(useUi.getState().diffWhitespace).toBe(DiffWhitespace.All);
    expect(invokeMock).toHaveBeenCalledWith("file_diff", {
      path: "/repo",
      file: "src/app.ts",
      staged: false,
      full: true,
      whitespace: "all",
    });
    expect(useRepo.getState().fileDiff?.hunks[0]?.lines[0]?.content).toBe("filtered");

    // Re-selecting the same mode is a no-op.
    invokeMock.mockClear();
    useRepo.getState().setDiffWhitespace(DiffWhitespace.All);
    await flushMicrotasks();
    expect(invokeMock).not.toHaveBeenCalled();

    // A truncated diff stays capped on mode switch.
    useRepo.setState({ fileDiff: diffFor("capped", true) });
    useRepo.getState().setDiffWhitespace(DiffWhitespace.Eol);
    await flushMicrotasks();
    expect(invokeMock).toHaveBeenCalledWith("file_diff", {
      path: "/repo",
      file: "src/app.ts",
      staged: false,
      full: null,
      whitespace: "eol",
    });
  });

  it("refetches active compare and fileHistory diffs in place", async () => {
    invokeMock.mockResolvedValue(diffFor("reloaded", false));
    useRepo.setState({
      compare: {
        base: "main",
        head: "feature",
        baseLabel: "main",
        headLabel: "feature",
        scope: "branch",
        title: "main..feature",
        files: [],
        loading: false,
        error: null,
        add: 0,
        del: 0,
        ahead: 0,
        behind: 0,
        pathFilter: "",
        selectedPath: "src/app.ts",
        selectedDiff: diffFor("old-compare", false),
        diffLoading: false,
        diffError: null,
      },
      fileHistory: {
        path: "src/app.ts",
        mode: "history",
        entries: [],
        loading: false,
        loadingMore: false,
        error: null,
        hasMore: false,
        nextOffset: 0,
        truncated: false,
        selectedOid: "c1",
        selectedPath: "src/old.ts",
        selectedDiff: diffFor("old-history", true),
        diffLoading: false,
        diffError: null,
        blame: null,
        blameLoading: false,
        blameError: null,
        blameRevision: null,
        blamePath: null,
        blameSelectedOid: null,
      },
    });

    useRepo.getState().setDiffWhitespace(DiffWhitespace.Change);
    await flushMicrotasks();

    expect(invokeMock).toHaveBeenCalledWith("compare_file_diff", {
      path: "/repo",
      base: "main",
      head: "feature",
      file: "src/app.ts",
      full: true,
      whitespace: "change",
    });
    expect(invokeMock).toHaveBeenCalledWith("commit_file_diff", {
      path: "/repo",
      oid: "c1",
      file: "src/old.ts",
      full: false,
      whitespace: "change",
    });
  });

  it("discards a slower response from an earlier whitespace mode", async () => {
    let resolveSlow!: (diff: FileDiff) => void;
    let resolveFast!: (diff: FileDiff) => void;
    invokeMock
      .mockReturnValueOnce(
        new Promise<FileDiff>((resolve) => {
          resolveSlow = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise<FileDiff>((resolve) => {
          resolveFast = resolve;
        }),
      );

    useRepo.setState({ selectedCommit: "c1" });
    const first = useRepo.getState().selectFile("src/app.ts", "commit");
    useRepo.getState().setDiffWhitespace(DiffWhitespace.All);

    // Newer mode resolves first; older mode settles later.
    resolveFast(diffFor("all-mode"));
    await flushMicrotasks();
    expect(useRepo.getState().fileDiff?.hunks[0]?.lines[0]?.content).toBe("all-mode");

    resolveSlow(diffFor("none-mode-stale"));
    await first;
    await flushMicrotasks();
    expect(useRepo.getState().fileDiff?.hunks[0]?.lines[0]?.content).toBe("all-mode");
  });
});
