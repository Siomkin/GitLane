import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileDiff } from "@/lib/api";
import { ReviewFileSection } from "@/features/changes/changes-workspace/ReviewFileSection";
import { DiffPane } from "@/features/history-inspect/DiffPane";
import { useRepo } from "@/store/repo";
import { emptyChanges } from "@/store/repo/types";
import { useUi } from "@/store/ui";
import { emptyIpcInvoke } from "@/test/ipcFixtures";
import { summary } from "@/test/repoFixtures";
import { ReviewWorkspace } from "./ReviewWorkspace";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

// A working-tree side carries a computed hash that is in no object database, so
// every surface that can show one has to read the new side by path.
const WORKTREE_OID = "b".repeat(40);
const image: FileDiff = {
  path: "assets/logo.png",
  status: "M",
  add: 0,
  del: 0,
  binary: true,
  truncated: false,
  hunks: [],
  oldSize: 4,
  newSize: 4,
  oldOid: "a".repeat(40),
  newOid: WORKTREE_OID,
};
const wipUnion = {
  wipSelected: true,
  selectedCommit: "c1",
  selectedCommits: ["c1"],
  selectionDiff: { commits: ["c1"], files: [], workingBase: "c0", loading: false, error: null },
};

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "read_binary_blob") {
      return Promise.resolve({ base64: btoa("# WT"), size: 4, truncated: false });
    }
    if (cmd === "working_file_differences") {
      return Promise.resolve({ diff: image, differences: [], wholeFile: false });
    }
    return emptyIpcInvoke(cmd);
  });
  useRepo.setState({
    summary,
    changes: emptyChanges,
    selectedFile: { path: image.path, source: "unstaged" },
    fileDiff: image,
    diffLoading: false,
    wipSelected: false,
    selectedCommit: null,
    selectedCommits: [],
    selectionDiff: null,
  });
  useUi.setState({ changesView: "staging", diffMode: "unified", diffWholeFile: false });
});

async function expectReadByPath(file: string) {
  await waitFor(() =>
    expect(invokeMock).toHaveBeenCalledWith(
      "read_binary_blob",
      expect.objectContaining({ oid: null, file }),
    ),
  );
  expect(invokeMock).not.toHaveBeenCalledWith(
    "read_binary_blob",
    expect.objectContaining({ oid: WORKTREE_OID }),
  );
}

describe("working-tree previews read the new side by path", () => {
  it("in the review pane, for an unstaged image", async () => {
    render(<ReviewWorkspace />);
    await expectReadByPath(image.path);
  });

  it("in the Include view", async () => {
    useUi.setState({ changesView: "include" });
    render(<ReviewWorkspace onBack={() => {}} />);
    await expectReadByPath(image.path);
  });

  it("in the changes workspace", async () => {
    render(
      <ReviewFileSection
        file={{ path: image.path, status: "M", add: 0, del: 0, binary: true }}
        source="unstaged"
        checked={false}
        expanded
        loading={false}
        diff={image}
        changes={emptyChanges}
        onHeader={() => {}}
        onToggle={() => {}}
      />,
    );
    await expectReadByPath(image.path);
  });

  it("in a comparison against the working tree", async () => {
    render(
      <DiffPane loading={false} diff={image} error={null} emptyLabel="" contextSource="unstaged" />,
    );
    await expectReadByPath(image.path);
  });

  it("for an image in a WIP + commits selection", async () => {
    useRepo.setState({ ...wipUnion, selectedFile: { path: image.path, source: "commit" } });
    render(<ReviewWorkspace />);
    await expectReadByPath(image.path);
  });

  it("for rendered markdown in a WIP + commits selection", async () => {
    useRepo.setState({
      ...wipUnion,
      selectedFile: { path: "README.md", source: "commit" },
      fileDiff: { ...image, path: "README.md", binary: false },
    });
    render(<ReviewWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await expectReadByPath("README.md");
  });
});
