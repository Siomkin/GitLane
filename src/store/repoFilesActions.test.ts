import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { invoke } from "@tauri-apps/api/core";
import { useRepo } from "./repo";

const invokeMock = vi.mocked(invoke);

const summary = {
  path: "/repo",
  workdir: "/repo",
  headBranch: "main",
  headOid: "c1",
  detached: false,
  unborn: false,
  isWorktree: false,
};

beforeEach(() => {
  invokeMock.mockReset();
  useRepo.setState({ summary, fileView: null });
});

// The diff view's Edit button (issue #687 item 3) opens the Files-tab editor
// straight in edit mode; a file the edit guards refuse must still open —
// read-only, with its blocked reason — rather than fail the open.
describe("openRepoFile with the edit flag", () => {
  it("keeps an index baseline through disk saves and refreshes the diff", async () => {
    const refresh = vi.spyOn(useRepo.getState(), "refresh").mockResolvedValue(true);
    useRepo.setState({ selectedFile: { path: "a.ts", source: "unstaged" } });
    invokeMock.mockImplementation(async (cmd) => {
      if (cmd === "repo_file_text") return { text: "disk\r\n", size: 6, expectedState: "s1", binary: false, truncated: false };
      if (cmd === "index_file_text") return "staged";
      if (cmd === "write_repo_file") return { size: 5, expectedState: "s2" };
      throw new Error(cmd);
    });
    const repo = useRepo.getState();
    await repo.openInlineDiffEdit("a.ts", "index");
    repo.updateFileDraft("new\n");
    await repo.reloadFileView();
    await repo.saveFileEdit();
    expect(useRepo.getState().fileView).toMatchObject({
      surface: "diff", baseline: "staged", content: { text: "new\r\n", expectedState: "s2" },
    });
    expect(refresh).toHaveBeenCalledWith({ scope: "worktree", quiet: true });
    repo.closeInlineDiffEdit();
    expect(useRepo.getState().fileView).toBeNull();
    refresh.mockRestore();
  });

  it("lands an editable text file in an open edit session", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "repo_file_text")
        return Promise.resolve({ text: "hello\n", size: 6, truncated: false, binary: false, expectedState: "s1" });
      if (cmd === "repo_file_head_text") return Promise.resolve(null);
      return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
    });

    await useRepo.getState().openRepoFile("README.md", true);

    const view = useRepo.getState().fileView;
    expect(view?.content?.text).toBe("hello\n");
    expect(view?.edit?.draft).toBe("hello\n");
    expect(view?.edit?.baseSize).toBe(6);
    expect(view?.edit?.baseExpectedState).toBe("s1");
  });

  it("opens a binary file read-only even when edit was requested", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "repo_file_text")
        return Promise.resolve({ size: 128, truncated: false, binary: true });
      if (cmd === "repo_file_head_text") return Promise.resolve(null);
      return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
    });

    await useRepo.getState().openRepoFile("logo.png", true);

    const view = useRepo.getState().fileView;
    expect(view?.content?.binary).toBe(true);
    expect(view?.edit).toBeUndefined();
  });
});
