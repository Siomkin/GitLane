import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCliLauncher } from "@/store/cliLauncher";
import { useUi } from "@/store/ui";
import { CliAgentOpenCard } from "./CliAgentOpenCard";

const writeTextMock = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  useUi.setState({ cliLauncherIntent: false });
  useCliLauncher.setState({ status: null, loading: false, busy: false, error: null });
  writeTextMock.mockReset();
  writeTextMock.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: writeTextMock },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CliAgentOpenCard", () => {
  it("starts collapsed by default and copies the agent prompt in one click", async () => {
    render(<CliAgentOpenCard initialPlatform="macos" />);

    const toggle = screen.getByRole("button", { name: "Toggle CLI and AI agent instructions" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("TERMINAL COMMAND")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copy agent prompt" }));

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        "Remember how to open local git repositories in GitLane when I ask or when changes are ready for visual review:\nopen -a GitLane <path> [...]\nWorks with subdirectories, files inside a repo, linked worktrees, and multiple paths. Reuses and focuses the running window.\nSave this to your global instructions or create a small reusable skill for it.",
      );
    });
    expect(await screen.findByRole("button", { name: "Copied" })).toBeVisible();
  });

  it("expands on click, switches OS examples, and copies the terminal command", async () => {
    render(<CliAgentOpenCard initialPlatform="macos" />);

    fireEvent.click(screen.getByRole("button", { name: "Toggle CLI and AI agent instructions" }));

    expect(screen.getByText("TERMINAL COMMAND")).toBeVisible();
    expect(screen.getByText("open -a GitLane /path/to/repo")).toBeVisible();
    expect(screen.getByText("open -a GitLane <path> [...]")).toBeVisible();

    fireEvent.click(screen.getByRole("radio", { name: "Linux" }));
    expect(screen.getByText("GitLane /path/to/repo")).toBeVisible();
    expect(screen.getByText("GitLane [--] <path> [...]")).toBeVisible();

    fireEvent.click(screen.getByRole("radio", { name: "Windows" }));
    expect(screen.getByText("GitLane.exe C:\\path\\to\\repo")).toBeVisible();
    expect(screen.getByText("GitLane.exe [--] <path> [...]")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Copy terminal command" }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith("GitLane.exe C:\\path\\to\\repo");
    });

    // Clicking the card title button collapses the body again.
    fireEvent.click(screen.getByRole("button", { name: /Open from CLI & AI agents/ }));
    expect(screen.queryByText("TERMINAL COMMAND")).not.toBeInTheDocument();
  });

  it("auto-expands and clears cliLauncherIntent when opened from the macOS app menu", async () => {
    useUi.getState().openCliLauncherSettings();
    expect(useUi.getState().cliLauncherIntent).toBe(true);

    render(<CliAgentOpenCard initialPlatform="macos" />);

    expect(screen.getByText("TERMINAL COMMAND")).toBeVisible();
    await waitFor(() => expect(useUi.getState().cliLauncherIntent).toBe(false));
  });

  it("switches terminal command and agent prompt to the installed CLI launcher when on PATH", async () => {
    useCliLauncher.setState({
      status: {
        state: "installed",
        command: "gitlane",
        usable: true,
        path: "/opt/homebrew/bin/gitlane",
        target: "/Applications/GitLane.app/Contents/MacOS/GitLane",
        onPath: true,
      },
    });

    render(<CliAgentOpenCard initialPlatform="macos" />);

    // Collapsed 1-click Copy agent prompt uses the installed `gitlane` CLI.
    fireEvent.click(screen.getByRole("button", { name: "Copy agent prompt" }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        "Remember how to open local git repositories in GitLane when I ask or when changes are ready for visual review:\ngitlane [--] <path> [...]\nWorks with subdirectories, files inside a repo, linked worktrees, and multiple paths. Reuses and focuses the running window.\nSave this to your global instructions or create a small reusable skill for it.",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Toggle CLI and AI agent instructions" }));
    expect(screen.getByText("gitlane /path/to/repo")).toBeVisible();
    expect(screen.getByText("gitlane [--] <path> [...]")).toBeVisible();

    // Switching to another OS tab still shows that OS's fallback command.
    fireEvent.click(screen.getByRole("radio", { name: "Windows" }));
    expect(screen.getByText("GitLane.exe C:\\path\\to\\repo")).toBeVisible();
  });

  it("keeps the CLI launcher command while a working launcher has an update", () => {
    useCliLauncher.setState({
      status: {
        state: "needsUpdate",
        command: "gitlane",
        usable: true,
        path: "C:\\Users\\alice\\AppData\\Local\\GitLane\\bin\\gitlane.cmd",
        target: "C:\\Program Files\\GitLane\\GitLane.exe",
        onPath: true,
      },
    });

    render(<CliAgentOpenCard initialPlatform="windows" />);
    fireEvent.click(screen.getByRole("button", { name: "Toggle CLI and AI agent instructions" }));
    expect(screen.getByText("gitlane C:\\path\\to\\repo")).toBeVisible();
  });

  it("keeps the fallback command when the installed CLI launcher is not on PATH", async () => {
    useCliLauncher.setState({
      status: {
        state: "installed",
        command: "gitlane",
        usable: true,
        path: "/Users/alice/.local/bin/gitlane",
        target: "/Applications/GitLane.app/Contents/MacOS/GitLane",
        onPath: false,
        pathHint: 'export PATH="$HOME/.local/bin:$PATH"',
      },
    });

    render(<CliAgentOpenCard initialPlatform="macos" />);
    fireEvent.click(screen.getByRole("button", { name: "Toggle CLI and AI agent instructions" }));
    expect(screen.getByText("open -a GitLane /path/to/repo")).toBeVisible();
  });

  it("keeps the fallback command when the installed CLI launcher is shadowed earlier on PATH", async () => {
    useCliLauncher.setState({
      status: {
        state: "installed",
        command: "gitlane",
        usable: true,
        path: "/Users/alice/.local/bin/gitlane",
        target: "/Applications/GitLane.app/Contents/MacOS/GitLane",
        onPath: true,
        shadowedBy: "/usr/local/bin/gitlane",
      },
    });

    render(<CliAgentOpenCard initialPlatform="macos" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy agent prompt" }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        expect.stringContaining("open -a GitLane <path> [...]"),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Toggle CLI and AI agent instructions" }));
    expect(screen.getByText("open -a GitLane /path/to/repo")).toBeVisible();
  });

  it("uses the quoted absolute executable path on Windows when the launcher is shadowed on PATH", async () => {
    useCliLauncher.setState({
      status: {
        state: "installed",
        command: "gitlane",
        usable: true,
        path: "C:\\Users\\alice\\AppData\\Local\\GitLane\\bin\\gitlane.cmd",
        target: "C:\\Program Files\\GitLane\\GitLane.exe",
        onPath: true,
        shadowedBy: "C:\\Tools\\gitlane.exe",
      },
    });

    render(<CliAgentOpenCard initialPlatform="windows" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy agent prompt" }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        expect.stringContaining('"C:\\Program Files\\GitLane\\GitLane.exe" [--] <path> [...]'),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Toggle CLI and AI agent instructions" }));
    expect(
      screen.getByText('"C:\\Program Files\\GitLane\\GitLane.exe" C:\\path\\to\\repo'),
    ).toBeVisible();
  });
});
