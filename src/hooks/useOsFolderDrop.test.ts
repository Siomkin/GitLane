import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

// OS folder drops onto the window (issue #717): the Tauri drag-drop listener
// state machine plus the open / focus / confirm-to-init executor.

const onDragDropEvent = vi.hoisted(() => vi.fn());
const probeDroppedPaths = vi.hoisted(() => vi.fn());
const initRepoInPlace = vi.hoisted(() => vi.fn());
const openRepo = vi.hoisted(() => vi.fn());
const loadRepo = vi.hoisted(() => vi.fn());
const showToast = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent }),
}));
// The hook early-returns outside Tauri; force the Tauri path for these tests.
vi.mock("@/lib/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/platform")>()),
  isTauri: true,
}));
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: { ...actual.api, probeDroppedPaths, initRepoInPlace, openRepo },
  };
});

import { handleDroppedPaths, useOsFolderDrop } from "./useOsFolderDrop";
import { useNotifications } from "@/store/notifications";
import { useRepo } from "@/store/repo";
import { openIntent } from "@/store/repoRequests";
import { useUi } from "@/store/ui";
import type { DroppedPathProbe, RepoSummary } from "@/lib/api";

const realRepoSlice = {
  loadRepo: useRepo.getState().loadRepo,
  openPaths: useRepo.getState().openPaths,
  summary: useRepo.getState().summary,
  pendingOpen: useRepo.getState().pendingOpen,
};
const realUiSlice = {
  showToast: useUi.getState().showToast,
  confirm: useUi.getState().confirm,
  settingsOpen: useUi.getState().settingsOpen,
};

const probe = (path: string, kind: DroppedPathProbe["kind"], repoRoot: string | null = null): DroppedPathProbe => ({
  path,
  kind,
  repoRoot,
});

beforeEach(() => {
  onDragDropEvent.mockReset().mockResolvedValue(() => {});
  probeDroppedPaths.mockReset();
  initRepoInPlace.mockReset().mockResolvedValue("/inited");
  openRepo.mockReset();
  loadRepo.mockReset().mockResolvedValue(undefined);
  showToast.mockReset();
  useNotifications.getState().dismissAll();
  useRepo.setState({ loadRepo, openPaths: ["/open-one"], summary: null, pendingOpen: null });
  useUi.setState({ showToast, confirm: null, settingsOpen: false });
});

afterEach(() => {
  useNotifications.getState().dismissAll();
  useRepo.setState(realRepoSlice);
  useUi.setState(realUiSlice);
});

describe("useOsFolderDrop", () => {
  it("tracks the native drag's presence over the window", async () => {
    const { result } = renderHook(() => useOsFolderDrop());
    expect(result.current).toBe(false);
    const handler = onDragDropEvent.mock.calls[0][0];

    handler({ payload: { type: "enter", paths: ["/w/repo"], position: { x: 1, y: 1 } } });
    await vi.waitFor(() => expect(result.current).toBe(true));

    handler({ payload: { type: "leave", position: { x: 1, y: 1 } } });
    await vi.waitFor(() => expect(result.current).toBe(false));

    handler({ payload: { type: "drop", paths: [], position: { x: 1, y: 1 } } });
    await vi.waitFor(() => expect(result.current).toBe(false));
  });

  it("stays hidden when a blocking modal (e.g. Settings) is open", async () => {
    useUi.setState({ settingsOpen: true });
    const { result } = renderHook(() => useOsFolderDrop());
    const handler = onDragDropEvent.mock.calls[0][0];

    handler({ payload: { type: "enter", paths: ["/w/repo"], position: { x: 1, y: 1 } } });
    await Promise.resolve();
    expect(result.current).toBe(false);
  });
});

describe("handleDroppedPaths", () => {
  it("ignores an empty drop", async () => {
    await handleDroppedPaths([]);
    expect(probeDroppedPaths).not.toHaveBeenCalled();
  });

  it("ignores drops while a blocking modal is open", async () => {
    useUi.setState({ settingsOpen: true });
    await handleDroppedPaths(["/w/one"]);
    expect(probeDroppedPaths).not.toHaveBeenCalled();
  });

  it("opens each dropped repository at its canonical root, sequentially", async () => {
    probeDroppedPaths.mockResolvedValue([
      probe("/w/one", "repository", "/w/one"),
      probe("/w/two/sub", "repository", "/w/two"),
    ]);
    await handleDroppedPaths(["/w/one", "/w/two/sub"]);
    expect(loadRepo.mock.calls.map((c) => c[0])).toEqual(["/w/one", "/w/two"]);
    expect(showToast).not.toHaveBeenCalled();
    expect(useNotifications.getState().toasts).toHaveLength(0);
  });

  it("focuses an already-open root the same way (loadRepo decides)", async () => {
    probeDroppedPaths.mockResolvedValue([probe("/open-one/sub", "repository", "/open-one")]);
    await handleDroppedPaths(["/open-one/sub"]);
    expect(loadRepo).toHaveBeenCalledTimes(1);
    expect(loadRepo.mock.calls[0][0]).toBe("/open-one");
  });

  it("reports skipped files with one light info notification", async () => {
    probeDroppedPaths.mockResolvedValue([
      probe("/w/notes.txt", "file"),
      probe("/w/repo", "repository", "/w/repo"),
      probe("/w/other.png", "file"),
    ]);
    await handleDroppedPaths(["/w/notes.txt", "/w/repo", "/w/other.png"]);
    expect(loadRepo).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
    const toasts = useNotifications.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0].kind).toBe("info");
    expect(toasts[0].title).toMatch(/2/);
  });

  it("stays silent when only a vanished path was dropped", async () => {
    probeDroppedPaths.mockResolvedValue([probe("/w/gone", "missing")]);
    await handleDroppedPaths(["/w/gone"]);
    expect(loadRepo).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(useNotifications.getState().toasts).toHaveLength(0);
  });

  it("toasts the probe failure instead of throwing", async () => {
    probeDroppedPaths.mockRejectedValue({ kind: "internal", message: "boom" });
    await handleDroppedPaths(["/w/x"]);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast.mock.calls[0][1]).toBe("error");
  });

  it("inits a dropped folder after the confirm resolves true, showing folder icon and full path", async () => {
    probeDroppedPaths.mockResolvedValue([probe("/w/plain", "folder")]);
    const done = handleDroppedPaths(["/w/plain"]);

    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    const confirm = useUi.getState().confirm!;
    expect(confirm.icon).toBe("worktree");
    expect(confirm.facts).toEqual([
      expect.objectContaining({ value: "/w/plain", kind: "path" }),
    ]);
    confirm.onConfirm();
    await done;

    expect(initRepoInPlace).toHaveBeenCalledWith("/w/plain", { preserveExistingGit: true });
    expect(loadRepo.mock.calls[0][0]).toBe("/inited");
  });

  it("a declined confirm abandons the init queue untouched", async () => {
    probeDroppedPaths.mockResolvedValue([probe("/w/a", "folder"), probe("/w/b", "folder")]);
    const done = handleDroppedPaths(["/w/a", "/w/b"]);

    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    // Dismiss the first dialog (ConfirmDialog's close precedes nothing here —
    // a Cancel button is closeConfirm with no onConfirm).
    useUi.getState().closeConfirm();
    await vi.waitFor(() => expect(useUi.getState().confirm).toBeNull());
    await done;

    expect(initRepoInPlace).not.toHaveBeenCalled();
    expect(loadRepo).not.toHaveBeenCalled();
    // The second folder's dialog never replaced the dismissed one.
    expect(useUi.getState().confirm).toBeNull();
  });

  it("settles the init confirm cleanly if another confirm replaces it", async () => {
    probeDroppedPaths.mockResolvedValue([probe("/w/a", "folder")]);
    const done = handleDroppedPaths(["/w/a"]);

    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    const replacement = { title: "Other modal", onConfirm: vi.fn() };
    useUi.getState().requestConfirm(replacement);
    await done;

    expect(initRepoInPlace).not.toHaveBeenCalled();
    expect(useUi.getState().confirm).toBe(replacement);
  });

  it("does not overwrite a dirty-draft confirm raised by loadRepoGuarded", async () => {
    const dirtyConfirm = { title: "Discard unsaved changes?", onConfirm: vi.fn() };
    loadRepo.mockImplementationOnce(async () => {
      useUi.getState().requestConfirm(dirtyConfirm);
    });
    probeDroppedPaths.mockResolvedValue([
      probe("/w/repo-a", "repository", "/w/repo-a"),
      probe("/w/repo-b", "repository", "/w/repo-b"),
      probe("/w/plain", "folder"),
    ]);
    await handleDroppedPaths(["/w/repo-a", "/w/repo-b", "/w/plain"]);

    expect(loadRepo).toHaveBeenCalledTimes(1);
    expect(useUi.getState().confirm).toBe(dirtyConfirm);
    expect(initRepoInPlace).not.toHaveBeenCalled();
  });

  it("preserves a confirmation opened while probeDroppedPaths is pending", async () => {
    let resolveProbe!: (value: DroppedPathProbe[]) => void;
    probeDroppedPaths.mockImplementationOnce(
      () => new Promise<DroppedPathProbe[]>((resolve) => { resolveProbe = resolve; }),
    );
    const done = handleDroppedPaths(["/w/plain"]);

    // Another action opens a confirm modal before the filesystem probe finishes.
    const existingConfirm = { title: "Delete branch?", onConfirm: vi.fn() };
    useUi.getState().requestConfirm(existingConfirm);
    resolveProbe([probe("/w/plain", "folder")]);
    await done;

    expect(useUi.getState().confirm).toBe(existingConfirm);
    expect(initRepoInPlace).not.toHaveBeenCalled();
    expect(loadRepo).not.toHaveBeenCalled();
  });

  it("preserves a modal opened between queued folder init confirmations", async () => {
    let resolveInit!: (value: string) => void;
    initRepoInPlace.mockImplementationOnce(
      () => new Promise<string>((resolve) => { resolveInit = resolve; }),
    );
    probeDroppedPaths.mockResolvedValue([probe("/w/a", "folder"), probe("/w/b", "folder")]);
    const done = handleDroppedPaths(["/w/a", "/w/b"]);

    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    const first = useUi.getState().confirm!;
    useUi.getState().closeConfirm();
    first.onConfirm();

    // While `/w/a` is initializing, another action opens a confirmation modal.
    await vi.waitFor(() => expect(initRepoInPlace).toHaveBeenCalledTimes(1));
    const concurrentConfirm = { title: "Drop stash?", onConfirm: vi.fn() };
    useUi.getState().requestConfirm(concurrentConfirm);
    resolveInit("/inited");
    await done;

    expect(useUi.getState().confirm).toBe(concurrentConfirm);
    expect(initRepoInPlace).toHaveBeenCalledTimes(1);
  });

  it("inits sequentially, one confirm at a time", async () => {
    probeDroppedPaths.mockResolvedValue([probe("/w/a", "folder"), probe("/w/b", "folder")]);
    const done = handleDroppedPaths(["/w/a", "/w/b"]);

    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    const first = useUi.getState().confirm!;
    useUi.getState().closeConfirm();
    first.onConfirm();
    await vi.waitFor(() => expect(initRepoInPlace).toHaveBeenCalledWith("/w/a", { preserveExistingGit: true }));
    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    expect(useUi.getState().confirm).not.toBe(first);
    const second = useUi.getState().confirm!;
    useUi.getState().closeConfirm();
    second.onConfirm();
    await done;

    expect(initRepoInPlace.mock.calls.map((c) => c[0])).toEqual(["/w/a", "/w/b"]);
    expect(loadRepo.mock.calls.map((c) => c[0])).toEqual(["/inited", "/inited"]);
  });

  it("opens the folder cleanly when initRepoInPlace reports alreadyARepository", async () => {
    initRepoInPlace.mockRejectedValue({
      kind: "git",
      code: "alreadyARepository",
      message: "already a repo",
    });
    probeDroppedPaths.mockResolvedValue([probe("/w/raced", "folder")]);
    const done = handleDroppedPaths(["/w/raced"]);

    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    useUi.getState().confirm!.onConfirm();
    await done;

    expect(loadRepo.mock.calls[0][0]).toBe("/w/raced");
    expect(showToast).not.toHaveBeenCalled();
  });

  it("aborts a real repo switch before onRepoSwitched closes a dialog opened during open_repo", async () => {
    // Use the real `loadRepo` implementation to verify phase-2 publication is
    // cancelled before `onRepoSwitched()` can wipe a confirm opened while
    // `api.openRepo` was in flight, and that the remaining drop batch stops.
    useRepo.setState({ loadRepo: realRepoSlice.loadRepo });
    let resolveOpen!: (summary: RepoSummary) => void;
    openRepo.mockImplementationOnce(
      () => new Promise<RepoSummary>((resolve) => { resolveOpen = resolve; }),
    );
    probeDroppedPaths.mockResolvedValue([
      probe("/w/repo-a", "repository", "/w/repo-a"),
      probe("/w/plain", "folder"),
    ]);

    const done = handleDroppedPaths(["/w/repo-a", "/w/plain"]);
    await vi.waitFor(() => expect(openRepo).toHaveBeenCalledWith("/w/repo-a"));

    const concurrentConfirm = { title: "Delete branch?", onConfirm: vi.fn() };
    useUi.getState().requestConfirm(concurrentConfirm);

    resolveOpen({
      path: "/w/repo-a",
      workdir: "/w/repo-a",
      headBranch: "main",
      headOid: "abc123",
      detached: false,
      unborn: false,
      isWorktree: false,
      mainPath: null,
    });
    await done;

    expect(useUi.getState().confirm).toBe(concurrentConfirm);
    expect(useRepo.getState().summary).toBeNull();
    expect(useRepo.getState().pendingOpen).toBeNull();
    expect(initRepoInPlace).not.toHaveBeenCalled();
  });

  it("stands down when a newer tab selection supersedes a pending probeDroppedPaths", async () => {
    let resolveProbe!: (value: DroppedPathProbe[]) => void;
    probeDroppedPaths.mockImplementationOnce(
      () => new Promise<DroppedPathProbe[]>((resolve) => { resolveProbe = resolve; }),
    );
    const done = handleDroppedPaths(["/w/dropped-repo", "/w/plain"]);

    // User switches tabs while `probeDroppedPaths` is still in flight.
    openIntent.claim();
    resolveProbe([
      probe("/w/dropped-repo", "repository", "/w/dropped-repo"),
      probe("/w/plain", "folder"),
    ]);
    await done;

    expect(loadRepo).not.toHaveBeenCalled();
    expect(useUi.getState().confirm).toBeNull();
    expect(initRepoInPlace).not.toHaveBeenCalled();
  });

  it("stops the drop batch if a newer navigation supersedes an in-flight dropped repo open", async () => {
    useRepo.setState({ loadRepo: realRepoSlice.loadRepo });
    let resolveDropped!: (summary: RepoSummary) => void;
    let resolveTab!: (summary: RepoSummary) => void;
    openRepo
      .mockImplementationOnce(
        () => new Promise<RepoSummary>((resolve) => { resolveDropped = resolve; }),
      )
      .mockImplementationOnce(
        () => new Promise<RepoSummary>((resolve) => { resolveTab = resolve; }),
      );
    probeDroppedPaths.mockResolvedValue([
      probe("/w/dropped-repo", "repository", "/w/dropped-repo"),
      probe("/w/plain", "folder"),
    ]);

    const dropDone = handleDroppedPaths(["/w/dropped-repo", "/w/plain"]);
    await vi.waitFor(() => expect(openRepo).toHaveBeenCalledWith("/w/dropped-repo"));

    // User clicks another tab while the dropped repo's `open_repo` is pending.
    const tabSwitch = realRepoSlice.loadRepo("/w/user-tab");
    await vi.waitFor(() => expect(openRepo).toHaveBeenCalledWith("/w/user-tab"));

    resolveTab({
      path: "/w/user-tab",
      workdir: "/w/user-tab",
      headBranch: "main",
      headOid: "tab123",
      detached: false,
      unborn: false,
      isWorktree: false,
      mainPath: null,
    });
    resolveDropped({
      path: "/w/dropped-repo",
      workdir: "/w/dropped-repo",
      headBranch: "main",
      headOid: "drop123",
      detached: false,
      unborn: false,
      isWorktree: false,
      mainPath: null,
    });
    await Promise.all([dropDone, tabSwitch]);

    expect(useRepo.getState().summary?.path).toBe("/w/user-tab");
    expect(useUi.getState().confirm).toBeNull();
    expect(initRepoInPlace).not.toHaveBeenCalled();
  });

  it("toasts an init failure and stops the queue", async () => {
    initRepoInPlace.mockRejectedValue({ kind: "internal", message: "nope" });
    probeDroppedPaths.mockResolvedValue([probe("/w/a", "folder"), probe("/w/b", "folder")]);
    const done = handleDroppedPaths(["/w/a", "/w/b"]);

    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    useUi.getState().confirm!.onConfirm();
    await done;

    expect(initRepoInPlace).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast.mock.calls[0][1]).toBe("error");
  });
});
