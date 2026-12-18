import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUi } from "@/store/ui";
import { CliAgentOpenCard } from "./CliAgentOpenCard";

const writeTextMock = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  useUi.setState({ cliLauncherIntent: false });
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
        "Remember how to open local git repositories in GitLane when I ask or when changes are ready for visual review:\nopen -a GitLane <path> [...]\nWorks with subdirectories, files inside a repo, linked worktrees, and multiple paths. Reuses the open window on macOS.\nSave this to your global instructions or create a small reusable skill for it.",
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
});
