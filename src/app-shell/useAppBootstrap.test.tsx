import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listenMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/event", () => ({
  emit: vi.fn(),
  listen: listenMock,
}));
vi.mock("@/lib/platform", async (load) => ({
  ...(await load<typeof import("@/lib/platform")>()),
  isTauri: true,
}));
vi.mock("@/hooks/useRepoWatcher", () => ({ useRepoWatcher: vi.fn() }));
vi.mock("./useCloseGuard", () => ({ useCloseGuard: vi.fn() }));

import { OPEN_PATHS_REQUESTED } from "@/lib/api";
import { useAccounts } from "@/store/accounts";
import { useExternalEditors } from "@/store/externalEditors";
import { useRepo } from "@/store/repo";
import { useUpdates } from "@/store/updates";
import { useAppBootstrap } from "./useAppBootstrap";

const realAccounts = useAccounts.getState();
const realExternalEditors = useExternalEditors.getState();
const realRepo = useRepo.getState();
const realUpdates = useUpdates.getState();

describe("useAppBootstrap", () => {
  const loadAccounts = vi.fn(async () => {});
  const loadForgeAuth = vi.fn(async () => {});
  const restoreSession = vi.fn(async () => {});
  const openExternalPaths = vi.fn(async () => {});
  const checkOnLaunch = vi.fn(async () => {});
  const loadExternalEditors = vi.fn(async () => {});

  beforeEach(() => {
    listenMock.mockReset();
    loadAccounts.mockClear();
    loadForgeAuth.mockClear();
    restoreSession.mockClear();
    openExternalPaths.mockClear();
    checkOnLaunch.mockClear();
    loadExternalEditors.mockClear();

    useAccounts.setState({ loadAccounts, loadForgeAuth });
    useRepo.setState({ restoreSession, openExternalPaths });
    useUpdates.setState({ checkOnLaunch });
    useExternalEditors.setState({ load: loadExternalEditors });
  });

  afterEach(() => {
    useAccounts.setState(realAccounts, true);
    useExternalEditors.setState(realExternalEditors, true);
    useRepo.setState(realRepo, true);
    useUpdates.setState(realUpdates, true);
  });

  it("subscribes to OPEN_PATHS_REQUESTED before calling restoreSession and forwards valid events", async () => {
    let resolveListen!: (unlisten: () => void) => void;
    let capturedHandler: ((event: { payload: unknown }) => void) | undefined;
    const unlisten = vi.fn();

    listenMock.mockImplementation((name: string, handler: (event: { payload: unknown }) => void) => {
      if (name === OPEN_PATHS_REQUESTED) capturedHandler = handler;
      return new Promise<() => void>((resolve) => {
        resolveListen = resolve;
      });
    });

    const { unmount } = renderHook(() => useAppBootstrap());

    expect(listenMock).toHaveBeenCalledWith(OPEN_PATHS_REQUESTED, expect.any(Function));
    expect(restoreSession).not.toHaveBeenCalled();

    resolveListen(unlisten);
    await vi.waitFor(() => {
      expect(restoreSession).toHaveBeenCalledTimes(1);
    });

    capturedHandler?.({ payload: { paths: ["/tmp/repo-a", "/tmp/repo-b"] } });
    expect(openExternalPaths).toHaveBeenCalledWith(["/tmp/repo-a", "/tmp/repo-b"]);

    unmount();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("cleans up a late listener registration and skips restoreSession when unmounted early", async () => {
    let resolveListen!: (unlisten: () => void) => void;
    const unlisten = vi.fn();

    listenMock.mockImplementation(
      () =>
        new Promise<() => void>((resolve) => {
          resolveListen = resolve;
        }),
    );

    const { unmount } = renderHook(() => useAppBootstrap());
    unmount();

    resolveListen(unlisten);
    await vi.waitFor(() => {
      expect(unlisten).toHaveBeenCalledTimes(1);
    });
    expect(restoreSession).not.toHaveBeenCalled();
  });

  it("still runs restoreSession if listener registration rejects while mounted", async () => {
    listenMock.mockRejectedValueOnce(new Error("event bridge unavailable"));

    renderHook(() => useAppBootstrap());

    await vi.waitFor(() => {
      expect(restoreSession).toHaveBeenCalledTimes(1);
    });
  });
});
