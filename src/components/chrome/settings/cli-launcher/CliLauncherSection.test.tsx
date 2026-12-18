import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CliLauncherStatus } from "@/lib/api";

const invokeMock = vi.hoisted(() => vi.fn());
const platformMock = vi.hoisted(() => ({ isTauri: true, isWindows: false }));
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
vi.mock("@/lib/platform", () => ({
  get isTauri() {
    return platformMock.isTauri;
  },
  get isWindows() {
    return platformMock.isWindows;
  },
}));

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
  platformMock.isTauri = true;
  platformMock.isWindows = false;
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
    useCliLauncher.setState({ error: "Refusing to overwrite unmanaged file" });
    act(() => {
      handler?.({ payload: { status: CONFLICT, ok: false } });
    });

    expect(screen.getByTestId("cli-launcher-badge")).toHaveTextContent("Conflict");
    expect(screen.getByText(/unmanaged file already exists/i)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Refusing to overwrite unmanaged file");
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();

    act(() => {
      handler?.({ payload: { status: INSTALLED_OFF_PATH, ok: true } });
    });
    expect(screen.getByTestId("cli-launcher-badge")).toHaveTextContent("Installed");
    expect(screen.queryByRole("alert")).toBeNull();

    unmount();
    expect(unlistenMock).toHaveBeenCalledTimes(1);
  });

  it("re-enables controls when remounted during an in-flight install or uninstall", async () => {
    let resolveInstall!: (status: CliLauncherStatus) => void;
    let resolveUninstall!: (status: CliLauncherStatus) => void;

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_status") return Promise.resolve(NOT_INSTALLED);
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
      return Promise.reject(new Error(`unexpected: ${cmd}`));
    });

    const firstMount = render(<CliLauncherSection />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Install" })).toBeEnabled(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(screen.getByRole("button", { name: "Install" })).toBeDisabled();

    // Collapse and reopen the Settings card before install settles.
    firstMount.unmount();
    const secondMount = render(<CliLauncherSection />);
    expect(screen.getByRole("button", { name: "Install" })).toBeDisabled();

    await act(async () => {
      resolveInstall(INSTALLED_OFF_PATH);
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Uninstall" })).toBeEnabled(),
    );

    // Repeat for uninstall.
    fireEvent.click(screen.getByRole("button", { name: "Uninstall" }));
    expect(screen.getByRole("button", { name: "Uninstall" })).toBeDisabled();

    secondMount.unmount();
    render(<CliLauncherSection />);
    expect(screen.getByRole("button", { name: "Uninstall" })).toBeDisabled();

    await act(async () => {
      resolveUninstall(NOT_INSTALLED);
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Install" })).toBeEnabled(),
    );
  });

  it("offers Repair PATH and context hint on Windows when installed off PATH, and hides it on Unix", async () => {
    const windowsOffPath: CliLauncherStatus = {
      state: "installed",
      command: "gitlane",
      path: "C:\\Users\\alice\\AppData\\Local\\GitLane\\bin\\gitlane.cmd",
      target: "C:\\Program Files\\GitLane\\GitLane.exe",
      onPath: false,
    };
    const windowsOnPath: CliLauncherStatus = { ...windowsOffPath, onPath: true };

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "cli_launcher_status") return Promise.resolve(windowsOffPath);
      if (cmd === "cli_launcher_install") return Promise.resolve(windowsOnPath);
      return Promise.reject(new Error(`unexpected: ${cmd}`));
    });

    // Non-Windows must never show Repair PATH even if pathHint is absent.
    const unixView = render(<CliLauncherSection />);
    await waitFor(() =>
      expect(screen.getByTestId("cli-launcher-badge")).toHaveTextContent("Installed"),
    );
    expect(screen.queryByRole("button", { name: "Repair PATH" })).toBeNull();
    expect(screen.queryByTestId("cli-launcher-repair-hint")).toBeNull();
    unixView.unmount();

    platformMock.isWindows = true;
    render(<CliLauncherSection />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Repair PATH" })).toBeEnabled(),
    );
    expect(screen.getByTestId("cli-launcher-repair-hint")).toHaveTextContent(/missing from your user PATH/i);
    expect(screen.queryByTestId("cli-launcher-path-hint")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Repair PATH" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Repair PATH" })).toBeNull(),
    );
    expect(screen.queryByTestId("cli-launcher-repair-hint")).toBeNull();
    expect(invokeMock).toHaveBeenCalledWith("cli_launcher_install");
  });
});
