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
  it("keeps capped diffs capped across whitespace toggles unless Show full diff was requested", async () => {
    invokeMock.mockResolvedValue(diffFor("filtered", false));
    // A large whitespace-only diff appears untruncated under Ignore All, but the
    // user never clicked Show full diff (`fileDiffFull` is false).
    useUi.setState({ diffWhitespace: DiffWhitespace.All });
    useRepo.setState({
      selectedFile: { path: "src/app.ts", source: "unstaged" },
      fileDiff: diffFor("raw", false),
      fileDiffFull: false,
    });

    useRepo.getState().setDiffWhitespace(DiffWhitespace.None);
    await flushMicrotasks();

    expect(invokeMock).toHaveBeenCalledWith("file_diff", {
      path: "/repo",
      file: "src/app.ts",
      staged: false,
      full: null,
      whitespace: "none",
      wholeFile: false,
    });

    // Re-selecting the same mode is a no-op.
    invokeMock.mockClear();
    useRepo.getState().setDiffWhitespace(DiffWhitespace.None);
    await flushMicrotasks();
    expect(invokeMock).not.toHaveBeenCalled();

    // After an explicit loadFullFileDiff(), switching modes preserves full: true.
    await useRepo.getState().loadFullFileDiff();
    expect(useRepo.getState().fileDiffFull).toBe(true);
    invokeMock.mockClear();

    useRepo.getState().setDiffWhitespace(DiffWhitespace.Eol);
    await flushMicrotasks();
    expect(invokeMock).toHaveBeenCalledWith("file_diff", {
      path: "/repo",
      file: "src/app.ts",
      staged: false,
      full: true,
      whitespace: "eol",
      wholeFile: false,
    });
  });

  it("clears the previous filtered patch immediately so a failed reload cannot re-enable staging on it", async () => {
    useUi.setState({ diffWhitespace: DiffWhitespace.All });
    useRepo.setState({
      selectedFile: { path: "src/app.ts", source: "unstaged" },
      fileDiff: diffFor("filtered-hunk", false),
      fileDiffFull: false,
    });
    invokeMock.mockRejectedValueOnce(new Error("read failed"));

    useRepo.getState().setDiffWhitespace(DiffWhitespace.None);
    // Cleared synchronously before the IPC resolves or rejects.
    expect(useRepo.getState().fileDiff).toBeNull();

    await flushMicrotasks();
    expect(useRepo.getState().fileDiff).toBeNull();
    expect(useRepo.getState().diffLoading).toBe(false);
    expect(useRepo.getState().error).toContain("read failed");
  });

  it("refetches active compare and fileHistory diffs honoring explicit diffFull only", async () => {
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
        diffFull: true,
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
        selectedDiff: diffFor("old-history", false),
        diffFull: false,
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
      wholeFile: false,
    });
    expect(invokeMock).toHaveBeenCalledWith("commit_file_diff", {
      path: "/repo",
      oid: "c1",
      file: "src/old.ts",
      full: false,
      whitespace: "change",
      wholeFile: false,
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
