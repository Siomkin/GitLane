import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

// OS folder drops onto the window (issue #717): the Tauri drag-drop listener
// state machine plus the open / focus / confirm-to-init executor.

const onDragDropEvent = vi.hoisted(() => vi.fn());
const probeDroppedPaths = vi.hoisted(() => vi.fn());
const initRepoInPlace = vi.hoisted(() => vi.fn());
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
    api: { ...actual.api, probeDroppedPaths, initRepoInPlace },
  };
});

import { handleDroppedPaths, useOsFolderDrop } from "./useOsFolderDrop";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import type { DroppedPathProbe } from "@/lib/api";

const realRepoSlice = {
  loadRepo: useRepo.getState().loadRepo,
  openPaths: useRepo.getState().openPaths,
};
const realUiSlice = {
  showToast: useUi.getState().showToast,
  confirm: useUi.getState().confirm,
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
  loadRepo.mockReset().mockResolvedValue(undefined);
  showToast.mockReset();
  useRepo.setState({ loadRepo, openPaths: ["/open-one"] });
  useUi.setState({ showToast });
});

afterEach(() => {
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
});

describe("handleDroppedPaths", () => {
  it("ignores an empty drop", async () => {
    await handleDroppedPaths([]);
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
  });

  it("focuses an already-open root the same way (loadRepo decides)", async () => {
    probeDroppedPaths.mockResolvedValue([probe("/open-one/sub", "repository", "/open-one")]);
    await handleDroppedPaths(["/open-one/sub"]);
    expect(loadRepo).toHaveBeenCalledTimes(1);
    expect(loadRepo).toHaveBeenCalledWith("/open-one");
  });

  it("reports skipped files with one light toast", async () => {
    probeDroppedPaths.mockResolvedValue([
      probe("/w/notes.txt", "file"),
      probe("/w/repo", "repository", "/w/repo"),
      probe("/w/other.png", "file"),
    ]);
    await handleDroppedPaths(["/w/notes.txt", "/w/repo", "/w/other.png"]);
    expect(loadRepo).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(String(showToast.mock.calls[0][0])).toMatch(/2/);
    expect(showToast.mock.calls[0][1]).toBe("ok");
  });

  it("stays silent when only a vanished path was dropped", async () => {
    probeDroppedPaths.mockResolvedValue([probe("/w/gone", "missing")]);
    await handleDroppedPaths(["/w/gone"]);
    expect(loadRepo).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("toasts the probe failure instead of throwing", async () => {
    probeDroppedPaths.mockRejectedValue({ kind: "internal", message: "boom" });
    await handleDroppedPaths(["/w/x"]);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast.mock.calls[0][1]).toBe("error");
  });

  it("inits a dropped folder after the confirm resolves true, then opens it", async () => {
    probeDroppedPaths.mockResolvedValue([probe("/w/plain", "folder")]);
    const done = handleDroppedPaths(["/w/plain"]);

    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    useUi.getState().confirm!.onConfirm();
    await done;

    expect(initRepoInPlace).toHaveBeenCalledWith("/w/plain");
    expect(loadRepo).toHaveBeenCalledWith("/inited");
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

  it("inits sequentially, one confirm at a time", async () => {
    probeDroppedPaths.mockResolvedValue([probe("/w/a", "folder"), probe("/w/b", "folder")]);
    const done = handleDroppedPaths(["/w/a", "/w/b"]);

    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    const first = useUi.getState().confirm!;
    first.onConfirm();
    await vi.waitFor(() => expect(initRepoInPlace).toHaveBeenCalledWith("/w/a"));
    await vi.waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    expect(useUi.getState().confirm).not.toBe(first);
    useUi.getState().confirm!.onConfirm();
    await done;

    expect(initRepoInPlace.mock.calls.map((c) => c[0])).toEqual(["/w/a", "/w/b"]);
    expect(loadRepo.mock.calls.map((c) => c[0])).toEqual(["/inited", "/inited"]);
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
