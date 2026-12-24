import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { invoke } from "@tauri-apps/api/core";
import type { FileDiff } from "@/lib/api";
import { DiffWhitespace } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { reconcileFileDiff } from "./fileDiff";
import { useUi } from "@/store/ui";

const invokeMock = vi.mocked(invoke);

const diff = (content: string): FileDiff => ({
  path: "src/app.ts",
  status: "M",
  add: 1,
  del: 0,
  binary: false,
  truncated: false,
  hunks: [
    {
      header: "@@ -1 +1 @@",
      lines: [{ kind: "ctx", oldNo: 1, newNo: 1, content }],
    },
  ],
});

beforeEach(() => {
  invokeMock.mockReset();
  useUi.setState({ diffWhitespace: DiffWhitespace.None });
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
    selectedFile: { path: "src/app.ts", source: "unstaged" },
    fileDiff: diff("stale"),
    fileDiffFull: false,
    wipSelected: false,
    selectedCommit: null,
    selectionDiff: null,
    diffLoading: false,
  });
});

// Saving an edit from the in-app editor fires the same worktree-scope refresh
// as an external edit; the open file's diff must re-read through it, or the
// pane the user returns to would show the pre-edit state (GL-123).
describe("reconcileFileDiff — the open diff follows worktree changes", () => {
  it("re-reads a selected working-tree file's diff capped unless fileDiffFull is set", async () => {
    const fresh = diff("fresh");
    invokeMock.mockResolvedValue(fresh);

    // Even when the displayed diff is untruncated, background reconcile stays
    // capped until the user explicitly requests "Show full diff".
    await reconcileFileDiff(useRepo.setState, useRepo.getState, "/repo");

    expect(invokeMock).toHaveBeenCalledWith("file_diff", {
      path: "/repo",
      file: "src/app.ts",
      staged: false,
      full: false,
      whitespace: "none",
      wholeFile: false,
    });
    // The published diff is the freshly fetched one (parsed through the IPC
    // schema, so assert on content rather than object identity).
    expect(useRepo.getState().fileDiff?.hunks[0]?.lines[0]?.content).toBe("fresh");

    // Once fileDiffFull is true, background reconcile preserves full: true.
    invokeMock.mockClear();
    useRepo.setState({ fileDiffFull: true });
    await reconcileFileDiff(useRepo.setState, useRepo.getState, "/repo");
    expect(invokeMock).toHaveBeenCalledWith("file_diff", {
      path: "/repo",
      file: "src/app.ts",
      staged: false,
      full: true,
      whitespace: "none",
      wholeFile: false,
    });
  });

  it("forwards the active diffWhitespace mode and drops late responses after a mode switch", async () => {
    useUi.setState({ diffWhitespace: DiffWhitespace.Change });
    let resolveFetch!: (value: FileDiff) => void;
    invokeMock.mockReturnValue(
      new Promise<FileDiff>((resolve) => {
        resolveFetch = resolve;
      }),
    );

    const pending = reconcileFileDiff(useRepo.setState, useRepo.getState, "/repo");
    expect(invokeMock).toHaveBeenCalledWith("file_diff", {
      path: "/repo",
      file: "src/app.ts",
      staged: false,
      full: false,
      whitespace: "change",
      wholeFile: false,
    });

    // User switches whitespace mode before the background reconcile settles.
    useUi.setState({ diffWhitespace: DiffWhitespace.All });
    resolveFetch(diff("from-old-mode"));
    await pending;

    expect(useRepo.getState().fileDiff?.hunks[0]?.lines[0]?.content).toBe("stale");
  });

  it("keeps the summary path in the guard — a stale read cannot land", async () => {
    invokeMock.mockResolvedValue(diff("late"));
    // The file was re-pointed while the fetch was out: the response must not
    // publish into the new selection.
    useRepo.setState({ selectedFile: { path: "src/other.ts", source: "unstaged" } });

    await reconcileFileDiff(useRepo.setState, useRepo.getState, "/repo");

    expect(invokeMock).toHaveBeenCalled();
    expect(useRepo.getState().fileDiff?.path).toBe("src/app.ts");
  });

  it("skips a committed file's diff — its oids are immutable", async () => {
    useRepo.setState({ selectedFile: { path: "src/app.ts", source: "commit" }, selectedCommit: "c1" });

    await reconcileFileDiff(useRepo.setState, useRepo.getState, "/repo");

    expect(invokeMock).not.toHaveBeenCalled();
  });
});
