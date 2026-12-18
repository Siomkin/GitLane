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

    await useCliLauncher.getState().install();
    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().busy).toBe(false);

    await useCliLauncher.getState().uninstall();
    expect(useCliLauncher.getState().status).toEqual(NOT_INSTALLED);
  });

  it("captures errors from load, install, and uninstall without throwing", async () => {
    invokeMock.mockRejectedValueOnce(new Error("status failed"));
    await useCliLauncher.getState().load();
    expect(useCliLauncher.getState().error).toContain("status failed");

    invokeMock.mockRejectedValueOnce(new Error("conflict on disk"));
    await useCliLauncher.getState().install();
    expect(useCliLauncher.getState().error).toContain("conflict on disk");

    invokeMock.mockRejectedValueOnce(new Error("cannot remove"));
    await useCliLauncher.getState().uninstall();
    expect(useCliLauncher.getState().error).toContain("cannot remove");
  });

  it("applies pushed status updates and clears errors", () => {
    useCliLauncher.setState({ error: "stale error", busy: true });
    useCliLauncher.getState().applyStatus(INSTALLED_OFF_PATH);

    expect(useCliLauncher.getState().status).toEqual(INSTALLED_OFF_PATH);
    expect(useCliLauncher.getState().error).toBeNull();
    expect(useCliLauncher.getState().busy).toBe(false);
  });
});
