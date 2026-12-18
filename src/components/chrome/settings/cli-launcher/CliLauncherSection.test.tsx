import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CliLauncherStatus } from "@/lib/api";

const invokeMock = vi.hoisted(() => vi.fn());
const listenHandlers = vi.hoisted(
  () => new Map<string, (event: { payload: unknown }) => void>(),
);
const unlistenMock = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, cb: (event: { payload: unknown }) => void) => {
    listenHandlers.set(name, cb);
    return unlistenMock;
  }),
  emit: vi.fn(),
}));
vi.mock("@/lib/platform", () => ({ isTauri: true }));

import { CLI_LAUNCHER_CHANGED } from "@/lib/api";
import { useCliLauncher } from "@/store/cliLauncher";
import { CliLauncherSection } from "./CliLauncherSection";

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

const NEEDS_UPDATE: CliLauncherStatus = {
  state: "needsUpdate",
  command: "gitlane",
  path: "/usr/local/bin/gitlane",
  target: "/Applications/GitLane.app/Contents/MacOS/GitLane",
  onPath: true,
};

const CONFLICT: CliLauncherStatus = {
  state: "conflict",
  command: "gitlane",
  path: "/usr/local/bin/gitlane",
  target: "/Applications/GitLane.app/Contents/MacOS/GitLane",
  onPath: true,
};

beforeEach(() => {
  invokeMock.mockReset();
  listenHandlers.clear();
  unlistenMock.mockReset();
  useCliLauncher.setState({
    status: null,
    loading: false,
    busy: false,
    error: null,
  });
});

describe("CliLauncherSection", () => {
  it("installs from notInstalled, shows copyable PATH hint when off PATH, and uninstalls", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_status") return Promise.resolve(NOT_INSTALLED);
      if (cmd === "cli_launcher_install") return Promise.resolve(INSTALLED_OFF_PATH);
      if (cmd === "cli_launcher_uninstall") return Promise.resolve(NOT_INSTALLED);
      return Promise.reject(new Error(`unexpected: ${cmd}`));
    });

    render(<CliLauncherSection />);
    await waitFor(() =>
      expect(screen.getByTestId("cli-launcher-badge")).toHaveTextContent("Not installed"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await waitFor(() =>
      expect(screen.getByTestId("cli-launcher-badge")).toHaveTextContent("Installed"),
    );
    expect(screen.getByTestId("cli-launcher-path-hint")).toHaveTextContent(
      'export PATH="$HOME/.local/bin:$PATH"',
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('export PATH="$HOME/.local/bin:$PATH"'),
    );

    fireEvent.click(screen.getByRole("button", { name: "Uninstall" }));
    await waitFor(() =>
      expect(screen.getByTestId("cli-launcher-badge")).toHaveTextContent("Not installed"),
    );
  });

  it("shows Update and Uninstall for needsUpdate, conflict guidance for conflict, and syncs on CLI_LAUNCHER_CHANGED", async () => {
    invokeMock.mockResolvedValueOnce(NEEDS_UPDATE);

    const { unmount } = render(<CliLauncherSection />);
    await waitFor(() =>
      expect(screen.getByTestId("cli-launcher-badge")).toHaveTextContent("Update available"),
    );
    expect(screen.getByRole("button", { name: "Update" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Uninstall" })).toBeInTheDocument();

    const handler = listenHandlers.get(CLI_LAUNCHER_CHANGED);
    expect(handler).toBeDefined();
    act(() => {
      handler?.({ payload: { status: CONFLICT } });
    });

    expect(screen.getByTestId("cli-launcher-badge")).toHaveTextContent("Conflict");
    expect(screen.getByText(/unmanaged file already exists/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();

    unmount();
    expect(unlistenMock).toHaveBeenCalledTimes(1);
  });
});
