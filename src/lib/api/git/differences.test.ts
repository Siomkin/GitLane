import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { stagingApi } from "./staging";
import { statusApi } from "./status";
import { DiffWhitespace, type ApplyLineRangeRequest } from "./types";

beforeEach(() => invokeMock.mockReset());

const request: ApplyLineRangeRequest = {
  file: "a.txt",
  staged: false,
  ranges: [
    {
      hunkIndex: 1,
      lineStart: 3,
      expected: [{ kind: "del", oldNo: 15, newNo: null, content: "l15" }],
    },
  ],
};

describe("line-range wrappers", () => {
  it("stages a range through apply_line_range", async () => {
    invokeMock.mockResolvedValue("Staged lines in a.txt");
    await expect(stagingApi.applyLineRange("/r", request)).resolves.toBe("Staged lines in a.txt");
    expect(invokeMock).toHaveBeenCalledWith("apply_line_range", { path: "/r", request });
  });

  it("reverts a range through revert_line_range", async () => {
    invokeMock.mockResolvedValue("Reverted lines in a.txt");
    await stagingApi.revertLineRange("/r", request);
    expect(invokeMock).toHaveBeenCalledWith("revert_line_range", { path: "/r", request });
  });

  it("rejects a misspelled range field before invoke", async () => {
    const bad = {
      ...request,
      ranges: [{ ...request.ranges[0], lineStrat: 3 }],
    } as unknown as ApplyLineRangeRequest;
    await expect(stagingApi.applyLineRange("/r", bad)).rejects.toThrow(/lineStrat/);
    expect(invokeMock).not.toHaveBeenCalled();
  });
});

describe("workingFileDifferences", () => {
  it("parses the differences read and forwards whitespace", async () => {
    invokeMock.mockResolvedValue({
      diff: { path: "a.txt", status: "M", add: 1, del: 1, binary: false, hunks: [], truncated: false },
      differences: [
        { hunkIndex: 0, lineStart: 3, lineEnd: 4, inclusion: "excluded", stage: request.ranges, unstage: [] },
      ],
      wholeFile: true,
    });
    const result = await statusApi.workingFileDifferences("/r", "a.txt", true);
    expect(invokeMock).toHaveBeenCalledWith("working_file_differences", {
      path: "/r",
      file: "a.txt",
      wholeFile: true,
      whitespace: null,
    });
    expect(result.differences[0].inclusion).toBe("excluded");

    await statusApi.workingFileDifferences("/r", "a.txt", false, DiffWhitespace.Change);
    expect(invokeMock).toHaveBeenLastCalledWith("working_file_differences", {
      path: "/r",
      file: "a.txt",
      wholeFile: false,
      whitespace: "change",
    });
  });

  it("forwards whitespace through all single-file diff wrappers", async () => {
    const emptyDiff = {
      path: "a.txt",
      status: "M",
      add: 0,
      del: 0,
      binary: false,
      hunks: [],
      truncated: false,
    };
    invokeMock.mockResolvedValue(emptyDiff);

    await statusApi.fileDiff("/r", "a.txt", false, true, DiffWhitespace.Eol, true);
    expect(invokeMock).toHaveBeenLastCalledWith("file_diff", {
      path: "/r",
      file: "a.txt",
      staged: false,
      full: true,
      whitespace: "eol",
      wholeFile: true,
    });

    await statusApi.commitFileDiff("/r", "abc", "a.txt", undefined, DiffWhitespace.All, true);
    expect(invokeMock).toHaveBeenLastCalledWith("commit_file_diff", {
      path: "/r",
      oid: "abc",
      file: "a.txt",
      full: null,
      whitespace: "all",
      wholeFile: true,
    });

    await statusApi.diffRangeFile("/r", "a", "b", "a.txt", false, DiffWhitespace.Change);
    expect(invokeMock).toHaveBeenLastCalledWith("diff_range_file", {
      path: "/r",
      base: "a",
      head: "b",
      file: "a.txt",
      full: false,
      whitespace: "change",
      wholeFile: null,
    });

    await statusApi.compareFileDiff("/r", "main", null, "a.txt", true, DiffWhitespace.All, false);
    expect(invokeMock).toHaveBeenLastCalledWith("compare_file_diff", {
      path: "/r",
      base: "main",
      head: null,
      file: "a.txt",
      full: true,
      whitespace: "all",
      wholeFile: false,
    });

    await statusApi.selectionDiffFile("/r", ["a", "b"], "a.txt", undefined, DiffWhitespace.Eol, true);
    expect(invokeMock).toHaveBeenLastCalledWith("selection_diff_file", {
      path: "/r",
      oids: ["a", "b"],
      file: "a.txt",
      full: null,
      whitespace: "eol",
      wholeFile: true,
    });
  });
});

describe("staged patch wrapper", () => {
  it("reads the staged diff, or null when it is over the cap", async () => {
    invokeMock.mockResolvedValueOnce("diff --git a/x b/x\n").mockResolvedValueOnce(null);
    await expect(statusApi.stagedPatch("/r", 100)).resolves.toBe("diff --git a/x b/x\n");
    await expect(statusApi.stagedPatch("/r", 1)).resolves.toBeNull();
    expect(invokeMock).toHaveBeenCalledWith("staged_patch", { path: "/r", maxBytes: 1 });
  });

  it("reads a commit, range or working-tree patch with optional sides", async () => {
    invokeMock.mockResolvedValueOnce(null);
    await expect(statusApi.diffPatch("/r", null, "abc", 5)).resolves.toBeNull();
    expect(invokeMock).toHaveBeenCalledWith("diff_patch", { path: "/r", base: null, head: "abc", maxBytes: 5 });
  });
});
