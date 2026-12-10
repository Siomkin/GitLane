import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const platformState = vi.hoisted(() => ({ isTauri: false }));
const listenTypedMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/platform", () => ({
  get isTauri() {
    return platformState.isTauri;
  },
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    listenTyped: listenTypedMock,
  };
});

vi.mock("@/hooks/useRepoWatcher", () => ({
  useRepoWatcher: vi.fn(),
}));

vi.mock("./useCloseGuard", () => ({
  useCloseGuard: vi.fn(),
}));

import { OPEN_PATHS_REQUESTED, openPathsRequestedEventSchema } from "@/lib/api";
import { useAccounts } from "@/store/accounts";
import { useExternalEditors } from "@/store/externalEditors";
import { useRepo } from "@/store/repo";
import { useUpdates } from "@/store/updates";
import { useAppBootstrap } from "./useAppBootstrap";

function BootstrapHarness() {
  useAppBootstrap();
  return null;
}

const realAccounts = useAccounts.getState();
const realExternalEditors = useExternalEditors.getState();
const realRepo = useRepo.getState();
const realUpdates = useUpdates.getState();

let loadAccounts: ReturnType<typeof vi.fn<() => Promise<void>>>;
let loadForgeAuth: ReturnType<typeof vi.fn<() => Promise<void>>>;
let restoreSession: ReturnType<typeof vi.fn<() => Promise<void>>>;
let openExternalPaths: ReturnType<typeof vi.fn<(paths: string[]) => Promise<void>>>;
let checkOnLaunch: ReturnType<typeof vi.fn<() => Promise<void>>>;
let loadExternalEditors: ReturnType<typeof vi.fn<() => Promise<void>>>;

beforeEach(() => {
  platformState.isTauri = false;
  listenTypedMock.mockReset();

  loadAccounts = vi.fn(async () => {});
  loadForgeAuth = vi.fn(async () => {});
  restoreSession = vi.fn(async () => {});
  openExternalPaths = vi.fn(async () => {});
  checkOnLaunch = vi.fn(async () => {});
  loadExternalEditors = vi.fn(async () => {});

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

describe("useAppBootstrap", () => {
  it("restores immediately without Tauri listeners in plain browser mode", () => {
    render(<BootstrapHarness />);

    expect(loadAccounts).toHaveBeenCalledTimes(1);
    expect(loadForgeAuth).toHaveBeenCalledTimes(1);
    expect(restoreSession).toHaveBeenCalledTimes(1);
    expect(listenTypedMock).not.toHaveBeenCalled();
    expect(checkOnLaunch).not.toHaveBeenCalled();
    expect(loadExternalEditors).not.toHaveBeenCalled();
  });

  it("awaits OPEN_PATHS_REQUESTED listener before restoreSession, forwards events, and cleans up on unmount", async () => {
    platformState.isTauri = true;
    const unlisten = vi.fn();
    let resolveListen!: (off: () => void) => void;
    let onEvent: ((payload: { paths: string[] }) => void) | undefined;

    listenTypedMock.mockImplementation((_name, _schema, handler) => {
      onEvent = handler;
      return new Promise<() => void>((resolve) => {
        resolveListen = resolve;
      });
    });

    const { unmount } = render(<BootstrapHarness />);

    expect(listenTypedMock).toHaveBeenCalledWith(
      OPEN_PATHS_REQUESTED,
      openPathsRequestedEventSchema,
      expect.any(Function),
    );
    expect(restoreSession).not.toHaveBeenCalled();
    expect(checkOnLaunch).toHaveBeenCalledTimes(1);
    expect(loadExternalEditors).toHaveBeenCalledTimes(1);

    resolveListen(unlisten);
    await waitFor(() => expect(restoreSession).toHaveBeenCalledTimes(1));

    onEvent?.({ paths: ["/tmp/qa-repo"] });
    expect(openExternalPaths).toHaveBeenCalledWith(["/tmp/qa-repo"]);

    unmount();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("unlistens immediately and skips restoreSession if unmounted before listenTyped resolves", async () => {
    platformState.isTauri = true;
    const unlisten = vi.fn();
    let resolveListen!: (off: () => void) => void;

    listenTypedMock.mockImplementation(
      () =>
        new Promise<() => void>((resolve) => {
          resolveListen = resolve;
        }),
    );

    const { unmount } = render(<BootstrapHarness />);
    unmount();

    resolveListen(unlisten);
    await waitFor(() => expect(unlisten).toHaveBeenCalledTimes(1));
    expect(restoreSession).not.toHaveBeenCalled();
  });

  it("falls back to restoreSession if listenTyped rejects while mounted", async () => {
    platformState.isTauri = true;
    listenTypedMock.mockRejectedValueOnce(new Error("event bus unavailable"));

    render(<BootstrapHarness />);

    await waitFor(() => expect(restoreSession).toHaveBeenCalledTimes(1));
  });
});
