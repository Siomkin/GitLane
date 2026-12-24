// Launch-time CLI path handoff and warm-instance OS open requests.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyIpcInvoke } from "@/test/ipcFixtures";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { RepoSummary } from "@/lib/api";
import { resolveText } from "@/lib/i18n";
import { SESSION_RESTORE_PHASE, useRepo } from "@/store/repo";
import { initialSessionRestorePhase, type FileViewState } from "@/store/repo/types";
import { useUi } from "@/store/ui";
import { defaultInvoke, emptyGraph, summary as baseSummary } from "@/test/repoFixtures";

const makeSummary = (path: string, overrides: Partial<RepoSummary> = {}): RepoSummary => ({
  ...baseSummary,
  path,
  workdir: path,
  headBranch: "main",
  isWorktree: false,
  mainPath: null,
  ...overrides,
});

const dirtyFileView = (): FileViewState =>
  ({
    path: "notes.md",
    content: { text: "saved" },
    loading: false,
    error: null,
    edit: {
      draft: "unsaved changes",
      baseSize: 5,
      baseExpectedState: "lease",
      saving: false,
      error: null,
    },
  }) as unknown as FileViewState;

const realRepoState = useRepo.getState();
const realShowToast = useUi.getState().showToast;

beforeEach(() => {
  localStorage.clear();
  invokeMock.mockReset();
  invokeMock.mockImplementation(emptyIpcInvoke);
  useRepo.setState(realRepoState, true);
  useRepo.setState({
    summary: null,
    openPaths: [],
    tabInfoByPath: {},
    recents: [],
    missingRepo: null,
    fileView: null,
    pendingOpen: null,
    sessionRestorePhase: SESSION_RESTORE_PHASE.Pending,
  });
  useUi.setState({ confirm: null, showToast: realShowToast });
});

afterEach(() => {
  useRepo.setState(realRepoState, true);
  useUi.setState({ confirm: null, showToast: realShowToast });
});

describe("initialSessionRestorePhase", () => {
  it("stays Complete for empty storage when not checking launch paths", () => {
    expect(initialSessionRestorePhase([], null)).toBe(SESSION_RESTORE_PHASE.Complete);
    expect(initialSessionRestorePhase([], null, false)).toBe(SESSION_RESTORE_PHASE.Complete);
  });

  it("starts Pending for empty storage when checking Tauri launch paths", () => {
    expect(initialSessionRestorePhase([], null, true)).toBe(SESSION_RESTORE_PHASE.Pending);
  });

  it("starts Pending whenever persisted tabs or lastPath exist", () => {
    expect(initialSessionRestorePhase(["/home/user/alpha"], null, false)).toBe(
      SESSION_RESTORE_PHASE.Pending,
    );
    expect(initialSessionRestorePhase([], "/home/user/alpha", false)).toBe(
      SESSION_RESTORE_PHASE.Pending,
    );
  });
});

describe("restoreSession with CLI launch paths", () => {
  it("focuses the CLI path over persisted lastPath while keeping and watching existing tabs", async () => {
    useRepo.setState({
      openPaths: ["/home/user/alpha", "/home/user/beta"],
      tabInfoByPath: {
        "/home/user/alpha": { isWorktree: false, mainPath: null, branch: "main" },
        "/home/user/beta": { isWorktree: false, mainPath: null, branch: "dev" },
      },
    });
    localStorage.setItem("gitlane.lastPath", "/home/user/alpha");

    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "take_launch_paths") return Promise.resolve(["/tmp/qa-repo"]);
      if (cmd === "recents_status") {
        return Promise.resolve([
          { path: "/home/user/alpha", exists: true, branch: "main", isWorktree: false, mainPath: null },
          { path: "/home/user/beta", exists: true, branch: "dev", isWorktree: false, mainPath: null },
        ]);
      }
      if (cmd === "open_repo" && args?.path === "/tmp/qa-repo") {
        return Promise.resolve(makeSummary("/tmp/qa-repo"));
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().restoreSession();

    const state = useRepo.getState();
    expect(state.summary?.path).toBe("/tmp/qa-repo");
    expect(state.openPaths).toEqual(["/home/user/alpha", "/home/user/beta", "/tmp/qa-repo"]);
    expect(state.sessionRestorePhase).toBe(SESSION_RESTORE_PHASE.Complete);
    expect(invokeMock.mock.calls.filter(([cmd]) => cmd === "open_repo")).toEqual([
      ["open_repo", { path: "/tmp/qa-repo" }],
    ]);
    expect(invokeMock).toHaveBeenCalledWith("watch_repo", { path: "/home/user/alpha" });
    expect(invokeMock).toHaveBeenCalledWith("watch_repo", { path: "/home/user/beta" });
  });

  it("opens directly on a fresh profile with empty storage", async () => {
    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "take_launch_paths") return Promise.resolve(["/tmp/qa-repo"]);
      if (cmd === "open_repo" && args?.path === "/tmp/qa-repo") {
        return Promise.resolve(makeSummary("/tmp/qa-repo"));
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().restoreSession();

    const state = useRepo.getState();
    expect(state.summary?.path).toBe("/tmp/qa-repo");
    expect(state.openPaths).toEqual(["/tmp/qa-repo"]);
    expect(state.sessionRestorePhase).toBe(SESSION_RESTORE_PHASE.Complete);
    expect(invokeMock).not.toHaveBeenCalledWith("recents_status", expect.anything());
  });

  it("falls back to normal session restore when take_launch_paths rejects", async () => {
    useRepo.setState({ openPaths: ["/home/user/alpha"] });
    localStorage.setItem("gitlane.lastPath", "/home/user/alpha");

    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "take_launch_paths") return Promise.reject(new Error("no ipc"));
      if (cmd === "recents_status") {
        return Promise.resolve([
          { path: "/home/user/alpha", exists: true, branch: "main", isWorktree: false, mainPath: null },
        ]);
      }
      if (cmd === "open_repo" && args?.path === "/home/user/alpha") {
        return Promise.resolve(makeSummary("/home/user/alpha"));
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().restoreSession();

    expect(useRepo.getState().summary?.path).toBe("/home/user/alpha");
    expect(useRepo.getState().sessionRestorePhase).toBe(SESSION_RESTORE_PHASE.Complete);
  });

  it("deduplicates a subdirectory launch against an already-open canonical tab", async () => {
    useRepo.setState({
      openPaths: ["/home/user/alpha", "/home/user/beta"],
    });
    localStorage.setItem("gitlane.lastPath", "/home/user/beta");

    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "take_launch_paths") return Promise.resolve(["/home/user/alpha/src/components"]);
      if (cmd === "recents_status") {
        return Promise.resolve([
          { path: "/home/user/alpha", exists: true, branch: "main", isWorktree: false, mainPath: null },
          { path: "/home/user/beta", exists: true, branch: "dev", isWorktree: false, mainPath: null },
        ]);
      }
      if (cmd === "open_repo" && args?.path === "/home/user/alpha/src/components") {
        return Promise.resolve(makeSummary("/home/user/alpha"));
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().restoreSession();

    const state = useRepo.getState();
    expect(state.summary?.path).toBe("/home/user/alpha");
    expect(state.openPaths).toEqual(["/home/user/alpha", "/home/user/beta"]);
  });

  it("groups a launched linked worktree beside its main repository tab", async () => {
    useRepo.setState({
      openPaths: ["/home/user/alpha", "/home/user/beta"],
      tabInfoByPath: {
        "/home/user/alpha": { isWorktree: false, mainPath: null, branch: "main" },
        "/home/user/beta": { isWorktree: false, mainPath: null, branch: "dev" },
      },
    });

    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "take_launch_paths") return Promise.resolve(["/home/user/alpha-wt"]);
      if (cmd === "recents_status") {
        return Promise.resolve([
          { path: "/home/user/alpha", exists: true, branch: "main", isWorktree: false, mainPath: null },
          { path: "/home/user/beta", exists: true, branch: "dev", isWorktree: false, mainPath: null },
        ]);
      }
      if (cmd === "open_repo" && args?.path === "/home/user/alpha-wt") {
        return Promise.resolve(
          makeSummary("/home/user/alpha-wt", {
            isWorktree: true,
            mainPath: "/home/user/alpha",
            headBranch: "feat",
          }),
        );
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().restoreSession();

    const state = useRepo.getState();
    expect(state.summary?.path).toBe("/home/user/alpha-wt");
    expect(state.openPaths).toEqual(["/home/user/alpha", "/home/user/alpha-wt", "/home/user/beta"]);
    expect(state.tabInfoByPath["/home/user/alpha-wt"]).toEqual({
      isWorktree: true,
      mainPath: "/home/user/alpha",
      branch: "feat",
    });
  });

  it("opens multiple valid repositories in argument order and activates the first", async () => {
    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "take_launch_paths") {
        return Promise.resolve(["/tmp/repo-one", "/tmp/repo-two"]);
      }
      if (cmd === "open_repo" && args?.path === "/tmp/repo-one") {
        return Promise.resolve(makeSummary("/tmp/repo-one", { headBranch: "main" }));
      }
      if (cmd === "open_repo" && args?.path === "/tmp/repo-two") {
        return Promise.resolve(makeSummary("/tmp/repo-two", { headBranch: "release" }));
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().restoreSession();

    const state = useRepo.getState();
    expect(state.openPaths).toEqual(["/tmp/repo-one", "/tmp/repo-two"]);
    expect(state.summary?.path).toBe("/tmp/repo-one");
    expect(state.tabInfoByPath["/tmp/repo-two"]).toEqual({
      isWorktree: false,
      mainPath: null,
      branch: "release",
    });
    expect(invokeMock).toHaveBeenCalledWith("watch_repo", { path: "/tmp/repo-two" });
  });

  it("toasts an invalid sibling path without adding a broken tab while opening the valid repo", async () => {
    const showToast = vi.fn();
    useUi.setState({ showToast });

    const notARepoError = {
      kind: "notARepository",
      message: "/tmp/not-a-repo is not a git repository",
      path: "/tmp/not-a-repo",
    };

    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "take_launch_paths") {
        return Promise.resolve(["/tmp/not-a-repo", "/tmp/repo-two"]);
      }
      if (cmd === "open_repo" && args?.path === "/tmp/not-a-repo") {
        return Promise.reject(notARepoError);
      }
      if (cmd === "open_repo" && args?.path === "/tmp/repo-two") {
        return Promise.resolve(makeSummary("/tmp/repo-two"));
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().restoreSession();

    const state = useRepo.getState();
    expect(state.summary?.path).toBe("/tmp/repo-two");
    expect(state.openPaths).toEqual(["/tmp/repo-two"]);
    expect(state.missingRepo).toBeNull();
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "notARepository",
        path: "/tmp/not-a-repo",
      }),
      "error",
      { repoPath: "/tmp/not-a-repo" },
    );
  });

  it("routes a single non-repository folder to MissingRepoScreen with notARepository kind", async () => {
    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "take_launch_paths") return Promise.resolve(["/tmp/plain-folder"]);
      if (cmd === "open_repo" && args?.path === "/tmp/plain-folder") {
        return Promise.reject({
          kind: "notARepository",
          message: "/tmp/plain-folder is not a git repository",
          path: "/tmp/plain-folder",
        });
      }
      return defaultInvoke(cmd);
    });

    await useRepo.getState().restoreSession();

    expect(useRepo.getState().missingRepo).toEqual({
      path: "/tmp/plain-folder",
      kind: "notARepository",
    });
  });

  it("routes a single nonexistent path to MissingRepoScreen with missing kind", async () => {
    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "take_launch_paths") return Promise.resolve(["/tmp/does-not-exist"]);
      if (cmd === "open_repo" && args?.path === "/tmp/does-not-exist") {
        return Promise.reject({
          kind: "missingPath",
          message: "Folder not found: /tmp/does-not-exist",
          path: "/tmp/does-not-exist",
        });
      }
      return defaultInvoke(cmd);
    });

    await useRepo.getState().restoreSession();

    expect(useRepo.getState().missingRepo).toEqual({
      path: "/tmp/does-not-exist",
      kind: "missing",
    });
  });

  it("routes multi-path launch where every path fails to MissingRepoScreen for the first target", async () => {
    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "take_launch_paths") {
        return Promise.resolve(["/tmp/missing-one", "/tmp/missing-two"]);
      }
      if (cmd === "open_repo") {
        return Promise.reject({
          kind: "missingPath",
          message: `Folder not found: ${args?.path}`,
          path: args?.path,
        });
      }
      return defaultInvoke(cmd);
    });

    await useRepo.getState().restoreSession();

    expect(useRepo.getState().missingRepo).toEqual({
      path: "/tmp/missing-one",
      kind: "missing",
    });
  });
});

describe("warm-instance openExternalPaths", () => {
  beforeEach(() => {
    useRepo.setState({
      summary: makeSummary("/home/user/alpha"),
      openPaths: ["/home/user/alpha"],
      sessionRestorePhase: SESSION_RESTORE_PHASE.Complete,
    });
  });

  it("switches immediately when no editor draft is dirty", async () => {
    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "open_repo" && args?.path === "/home/user/beta") {
        return Promise.resolve(makeSummary("/home/user/beta"));
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().openExternalPaths(["/home/user/beta"]);

    expect(useUi.getState().confirm).toBeNull();
    expect(useRepo.getState().summary?.path).toBe("/home/user/beta");
    expect(useRepo.getState().openPaths).toEqual(["/home/user/alpha", "/home/user/beta"]);
  });

  it("prompts when an editor draft is dirty and keeps the draft if declined", async () => {
    const dirty = dirtyFileView();
    useRepo.setState({ fileView: dirty });

    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "open_repo" && args?.path === "/home/user/beta") {
        return Promise.resolve(makeSummary("/home/user/beta"));
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().openExternalPaths(["/home/user/beta"]);

    const dialog = useUi.getState().confirm;
    expect(dialog).not.toBeNull();
    expect(resolveText(dialog!.title)).toBe("Discard unsaved changes?");
    expect(useRepo.getState().summary?.path).toBe("/home/user/alpha");

    // Declining clears the dialog and keeps the active repo and dirty draft intact.
    useUi.setState({ confirm: null });
    expect(useRepo.getState().summary?.path).toBe("/home/user/alpha");
    expect(useRepo.getState().fileView).toBe(dirty);
    expect(invokeMock.mock.calls.filter(([cmd]) => cmd === "open_repo")).toEqual([]);
  });

  it("switches to the requested repository after confirming dirty-draft discard", async () => {
    useRepo.setState({ fileView: dirtyFileView() });

    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "open_repo" && args?.path === "/home/user/beta") {
        return Promise.resolve(makeSummary("/home/user/beta"));
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().openExternalPaths(["/home/user/beta"]);

    const dialog = useUi.getState().confirm;
    expect(dialog).not.toBeNull();
    useUi.setState({ confirm: null });
    dialog!.onConfirm();

    await vi.waitFor(() => {
      expect(useRepo.getState().summary?.path).toBe("/home/user/beta");
    });
    expect(useRepo.getState().openPaths).toEqual(["/home/user/alpha", "/home/user/beta"]);
  });

  it("watches every added tab when a warm multi-path open is declined for a dirty draft", async () => {
    const dirty = dirtyFileView();
    useRepo.setState({ fileView: dirty });

    invokeMock.mockImplementation((cmd: string, args?: { path?: string }) => {
      if (cmd === "open_repo" && args?.path === "/tmp/repo-one") {
        return Promise.resolve(makeSummary("/tmp/repo-one"));
      }
      if (cmd === "open_repo" && args?.path === "/tmp/repo-two") {
        return Promise.resolve(makeSummary("/tmp/repo-two"));
      }
      if (cmd === "commit_graph") return Promise.resolve(emptyGraph);
      return defaultInvoke(cmd);
    });

    await useRepo.getState().openExternalPaths(["/tmp/repo-one", "/tmp/repo-two"]);

    expect(useUi.getState().confirm).not.toBeNull();
    useUi.setState({ confirm: null });

    expect(useRepo.getState().summary?.path).toBe("/home/user/alpha");
    expect(useRepo.getState().fileView).toBe(dirty);
    expect(useRepo.getState().openPaths).toEqual([
      "/home/user/alpha",
      "/tmp/repo-one",
      "/tmp/repo-two",
    ]);
    expect(invokeMock).toHaveBeenCalledWith("watch_repo", { path: "/tmp/repo-one" });
    expect(invokeMock).toHaveBeenCalledWith("watch_repo", { path: "/tmp/repo-two" });
  });

  it("ignores empty path lists", async () => {
    await useRepo.getState().openExternalPaths(["", ""]);
    expect(invokeMock).not.toHaveBeenCalled();
    expect(useRepo.getState().summary?.path).toBe("/home/user/alpha");
  });
});
