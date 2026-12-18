import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CliLauncherStatus } from "@/lib/api";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { useCliLauncher } from "./cliLauncher";

const NOT_INSTALLED: CliLauncherStatus = {
  state: "notInstalled",
  command: "gitlane",
  path: "/usr/local/bin/gitlane",
  target: "/Applications/GitLane.app/Contents/MacOS/GitLane",
  onPath: true,
};

const INSTALLED_OFF_PATH: CliLauncherStatus = {
  state: "installed",
  command: "gitlane",
  path: "/Users/alice/.local/bin/gitlane",
  target: "/Applications/GitLane.app/Contents/MacOS/GitLane",
  onPath: false,
  pathHint: 'export PATH="$HOME/.local/bin:$PATH"',
};

beforeEach(() => {
  invokeMock.mockReset();
  useCliLauncher.setState({
    status: null,
    loading: false,
    busy: false,
    error: null,
  });
});

describe("useCliLauncher", () => {
  it("loads, installs, and uninstalls launcher status cleanly", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_status") return Promise.resolve(NOT_INSTALLED);
      if (cmd === "cli_launcher_install") return Promise.resolve(INSTALLED_OFF_PATH);
      if (cmd === "cli_launcher_uninstall") return Promise.resolve(NOT_INSTALLED);
      return Promise.reject(new Error(`unexpected command: ${cmd}`));
    });

    await useCliLauncher.getState().load();
    expect(useCliLauncher.getState().status).toEqual(NOT_INSTALLED);
    expect(useCliLauncher.getState().error).toBeNull();
    invokeMock.mockClear();

    await useCliLauncher.getState().install();
    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().busy).toBe(false);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("cli_launcher_install");

    invokeMock.mockClear();
    await useCliLauncher.getState().uninstall();
    expect(useCliLauncher.getState().status).toEqual(NOT_INSTALLED);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("cli_launcher_uninstall");
  });

  it("captures errors from load, install, and uninstall and refreshes live status on mutation failure", async () => {
    invokeMock.mockRejectedValueOnce(new Error("status failed"));
    await useCliLauncher.getState().load();
    expect(useCliLauncher.getState().error).toContain("status failed");

    const conflict: CliLauncherStatus = { ...NOT_INSTALLED, state: "conflict" };
    invokeMock
      .mockRejectedValueOnce(new Error("conflict on disk"))
      .mockResolvedValueOnce(conflict);
    await useCliLauncher.getState().install();
    expect(useCliLauncher.getState().error).toContain("conflict on disk");
    expect(useCliLauncher.getState().status).toEqual(conflict);

    invokeMock
      .mockRejectedValueOnce(new Error("cannot remove"))
      .mockResolvedValueOnce(conflict);
    await useCliLauncher.getState().uninstall();
    expect(useCliLauncher.getState().error).toContain("cannot remove");
    expect(useCliLauncher.getState().status).toEqual(conflict);
  });

  it("clears prior errors on successful external install events and preserves them on failed refreshes", () => {
    useCliLauncher.setState({ error: "write denied", busy: true });
    useCliLauncher.getState().applyStatus(NOT_INSTALLED, false);

    expect(useCliLauncher.getState().status).toEqual(NOT_INSTALLED);
    expect(useCliLauncher.getState().error).toBe("write denied");
    expect(useCliLauncher.getState().busy).toBe(false);

    // Out-of-band macOS menu install succeeds and clears the stale error banner.
    useCliLauncher.getState().applyStatus(INSTALLED_OFF_PATH, true);
    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().error).toBeNull();
  });

  it("preserves a failed mutation error when a non-success status event arrives afterward", async () => {
    invokeMock
      .mockRejectedValueOnce(new Error("write denied"))
      .mockResolvedValueOnce(NOT_INSTALLED);
    await useCliLauncher.getState().install();
    expect(useCliLauncher.getState().error).toBe("write denied");

    // Failed-refresh CLI_LAUNCHER_CHANGED event must not erase the error.
    useCliLauncher.getState().applyStatus(NOT_INSTALLED, false);
    expect(useCliLauncher.getState().status).toEqual(NOT_INSTALLED);
    expect(useCliLauncher.getState().error).toBe("write denied");

    // A subsequent explicit successful operation clears the error.
    invokeMock.mockResolvedValueOnce(INSTALLED_OFF_PATH);
    await useCliLauncher.getState().install();
    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().error).toBeNull();
  });

  it("does not let a concurrent load supersede an in-flight install or uninstall", async () => {
    let resolveInstall!: (status: CliLauncherStatus) => void;
    let resolveUninstall!: (status: CliLauncherStatus) => void;

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_install") {
        return new Promise<CliLauncherStatus>((resolve) => {
          resolveInstall = resolve;
        });
      }
      if (cmd === "cli_launcher_uninstall") {
        return new Promise<CliLauncherStatus>((resolve) => {
          resolveUninstall = resolve;
        });
      }
      if (cmd === "cli_launcher_status") {
        return Promise.resolve(NOT_INSTALLED);
      }
      return Promise.reject(new Error(`unexpected command: ${cmd}`));
    });

    const installPromise = useCliLauncher.getState().install();
    expect(useCliLauncher.getState().busy).toBe(true);

    // A status read triggered mid-install (e.g. remounting Settings) must be ignored.
    await useCliLauncher.getState().load();
    expect(useCliLauncher.getState().busy).toBe(true);
    expect(useCliLauncher.getState().loading).toBe(false);

    resolveInstall(INSTALLED_OFF_PATH);
    await installPromise;
    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().busy).toBe(false);

    const uninstallPromise = useCliLauncher.getState().uninstall();
    expect(useCliLauncher.getState().busy).toBe(true);

    await useCliLauncher.getState().load();
    expect(useCliLauncher.getState().busy).toBe(true);

    resolveUninstall(NOT_INSTALLED);
    await uninstallPromise;
    expect(useCliLauncher.getState().status).toEqual(NOT_INSTALLED);
    expect(useCliLauncher.getState().busy).toBe(false);
  });

  it("discards a slow load that settles after a mutation starts", async () => {
    let resolveLoad!: (status: CliLauncherStatus) => void;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_status") {
        return new Promise<CliLauncherStatus>((resolve) => {
          resolveLoad = resolve;
        });
      }
      if (cmd === "cli_launcher_install") {
        return Promise.resolve(INSTALLED_OFF_PATH);
      }
      return Promise.reject(new Error(`unexpected command: ${cmd}`));
    });

    const loadPromise = useCliLauncher.getState().load();
    await useCliLauncher.getState().install();
    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);

    resolveLoad(NOT_INSTALLED);
    await loadPromise;
    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().loading).toBe(false);
    expect(useCliLauncher.getState().busy).toBe(false);
  });

  it("reconciles status when an external CLI_LAUNCHER_CHANGED event overlaps an in-flight uninstall", async () => {
    let resolveUninstall!: (status: CliLauncherStatus) => void;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_uninstall") {
        return new Promise<CliLauncherStatus>((resolve) => {
          resolveUninstall = resolve;
        });
      }
      if (cmd === "cli_launcher_status") {
        return Promise.resolve(NOT_INSTALLED);
      }
      return Promise.reject(new Error(`unexpected command: ${cmd}`));
    });

    const uninstallPromise = useCliLauncher.getState().uninstall();
    expect(useCliLauncher.getState().busy).toBe(true);

    // Simulate a macOS menu install event arriving before Settings uninstall settles.
    useCliLauncher.getState().applyStatus(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().busy).toBe(true);

    resolveUninstall(NOT_INSTALLED);
    await uninstallPromise;

    expect(invokeMock).toHaveBeenCalledWith("cli_launcher_status");
    expect(useCliLauncher.getState().status).toEqual(NOT_INSTALLED);
    expect(useCliLauncher.getState().busy).toBe(false);
  });

  it("does not let a stale reconciliation response overwrite a newer launcher event", async () => {
    let resolveUninstall!: (status: CliLauncherStatus) => void;
    let resolveReconcile!: (status: CliLauncherStatus) => void;
    let markReconcileStarted!: () => void;
    const reconcileStarted = new Promise<void>((resolve) => {
      markReconcileStarted = resolve;
    });

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_uninstall") {
        return new Promise<CliLauncherStatus>((resolve) => {
          resolveUninstall = resolve;
        });
      }
      if (cmd === "cli_launcher_status") {
        markReconcileStarted();
        return new Promise<CliLauncherStatus>((resolve) => {
          resolveReconcile = resolve;
        });
      }
      return Promise.reject(new Error(`unexpected command: ${cmd}`));
    });

    const uninstallPromise = useCliLauncher.getState().uninstall();
    useCliLauncher.getState().applyStatus(NOT_INSTALLED);
    resolveUninstall(NOT_INSTALLED);

    await reconcileStarted;

    // A newer menu install event arrives while reconciliation is still in flight.
    useCliLauncher.getState().applyStatus(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);

    // Older reconciliation response settles with notInstalled and must be discarded.
    resolveReconcile(NOT_INSTALLED);
    await uninstallPromise;

    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().busy).toBe(false);
  });

  it("does not restore a superseded mutation error when a successful external install arrives mid-reconciliation", async () => {
    let rejectInstall!: (error: Error) => void;
    let resolveReconcile!: (status: CliLauncherStatus) => void;
    let markReconcileStarted!: () => void;
    const reconcileStarted = new Promise<void>((resolve) => {
      markReconcileStarted = resolve;
    });

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_install") {
        return new Promise<CliLauncherStatus>((_, reject) => {
          rejectInstall = reject;
        });
      }
      if (cmd === "cli_launcher_status") {
        markReconcileStarted();
        return new Promise<CliLauncherStatus>((resolve) => {
          resolveReconcile = resolve;
        });
      }
      return Promise.reject(new Error(`unexpected command: ${cmd}`));
    });

    const installPromise = useCliLauncher.getState().install();
    rejectInstall(new Error("write denied"));

    await reconcileStarted;

    // A successful macOS menu install arrives while the failed Settings install
    // is still reconciling.
    useCliLauncher.getState().applyStatus(INSTALLED_OFF_PATH, true);
    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().error).toBeNull();

    // Older reconciliation settles; neither the stale status nor the superseded
    // "write denied" error may overwrite the successful menu install.
    resolveReconcile(NOT_INSTALLED);
    await installPromise;

    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().error).toBeNull();
    expect(useCliLauncher.getState().busy).toBe(false);
  });

  it("preserves a subsequent uninstall error when a successful external install event arrived during uninstall", async () => {
    let rejectUninstall!: (error: Error) => void;

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_uninstall") {
        return new Promise<CliLauncherStatus>((_, reject) => {
          rejectUninstall = reject;
        });
      }
      if (cmd === "cli_launcher_status") {
        return Promise.resolve(INSTALLED_OFF_PATH);
      }
      return Promise.reject(new Error(`unexpected command: ${cmd}`));
    });

    const uninstallPromise = useCliLauncher.getState().uninstall();

    // A successful macOS menu install completes before Settings uninstall rejects.
    useCliLauncher.getState().applyStatus(INSTALLED_OFF_PATH, true);

    rejectUninstall(new Error("cannot remove"));
    await uninstallPromise;

    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().error).toBe("cannot remove");
    expect(useCliLauncher.getState().busy).toBe(false);
  });

  it("clears busy when overlapping mutations settle out of order", async () => {
    let resolveFirst!: (status: CliLauncherStatus) => void;
    let resolveSecond!: (status: CliLauncherStatus) => void;

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_install") {
        return new Promise<CliLauncherStatus>((resolve) => {
          resolveFirst = resolve;
        });
      }
      if (cmd === "cli_launcher_uninstall") {
        return new Promise<CliLauncherStatus>((resolve) => {
          resolveSecond = resolve;
        });
      }
      return Promise.reject(new Error(`unexpected command: ${cmd}`));
    });

    const first = useCliLauncher.getState().install();
    const second = useCliLauncher.getState().uninstall();
    expect(useCliLauncher.getState().busy).toBe(true);

    // Newer mutation settles first; busy stays true while older mutation is still in flight.
    resolveSecond(NOT_INSTALLED);
    await second;
    expect(useCliLauncher.getState().status).toEqual(NOT_INSTALLED);
    expect(useCliLauncher.getState().busy).toBe(true);

    // Older mutation settles last; its stale result is ignored and busy clears.
    resolveFirst(INSTALLED_OFF_PATH);
    await first;
    expect(useCliLauncher.getState().status).toEqual(NOT_INSTALLED);
    expect(useCliLauncher.getState().busy).toBe(false);
  });
});
