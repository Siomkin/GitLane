import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { useLanguageSync } from "@/hooks/useResolvedLanguage";
import { useIdentities } from "@/store/identities";
import { useUi } from "@/store/ui";
import { useRepo } from "@/store/repo";
import { SettingsModal } from "./SettingsModal";

function SettingsModalWithLanguageSync() {
  useLanguageSync();
  return <SettingsModal />;
}

beforeEach(() => {
  useRepo.setState({ summary: null, forge: null });
  invokeMock.mockReset();
  invokeMock.mockResolvedValue([]); // terminal_agents_get etc.
  useUi.setState({
    settingsOpen: true,
    settingsTab: "general",
    language: "system",
    confirm: null,
    prompt: null,
    githubSignin: null,
  });
});

describe("SettingsModal", () => {
  it("renders nothing while closed", () => {
    useUi.setState({ settingsOpen: false });
    const { container } = render(<SettingsModal />);
    expect(container).toBeEmptyDOMElement();
  });

  it("exposes accessible dialog semantics", () => {
    render(<SettingsModal />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    // The dialog is labelled by the visible "Settings" title.
    const labelId = dialog.getAttribute("aria-labelledby");
    expect(labelId && document.getElementById(labelId)?.textContent).toBe("Settings");
  });

  it("routes nav clicks to the matching panel and marks the active tab", () => {
    render(<SettingsModal />);
    expect(screen.getByText("Appearance and layout preferences.")).toBeInTheDocument();

    const accountsNav = screen.getByRole("button", { name: "Accounts" });
    fireEvent.click(accountsNav);
    expect(useUi.getState().settingsTab).toBe("accounts");
    expect(accountsNav).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();

    const identitiesNav = screen.getByRole("button", { name: "Identities" });
    fireEvent.click(identitiesNav);
    expect(useUi.getState().settingsTab).toBe("identities");
    expect(identitiesNav).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("Manual identities")).toBeInTheDocument();

    // Per-repo Identity is now its own window (RepoSettingsModal), so the global
    // nav only carries GLOBAL tabs — switch to another to confirm routing.
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: "About" }));
    expect(useUi.getState().settingsTab).toBe("about");
  });

  it("groups AI Agents, Terminal Agents, and Prompts under AI", () => {
    render(<SettingsModal />);
    const nav = within(screen.getByRole("navigation"));
    expect(nav.getByText("AI")).toBeInTheDocument();
    fireEvent.click(nav.getByRole("button", { name: "Prompts" }));
    expect(useUi.getState().settingsTab).toBe("prompts");
    expect(screen.getByRole("heading", { name: "Prompts" })).toBeInTheDocument();
  });

  it("routes External Editors under Application to the ExternalEditorsSettings panel", async () => {
    render(<SettingsModal />);
    const nav = within(screen.getByRole("navigation"));
    expect(nav.getByText("APPLICATION")).toBeInTheDocument();
    fireEvent.click(nav.getByRole("button", { name: "External Editors" }));
    expect(useUi.getState().settingsTab).toBe("editors");
    expect(await screen.findByRole("heading", { name: "External Editors" })).toBeInTheDocument();
  });

  it("no longer exposes an Identity tab in the global nav (it moved to repo settings)", () => {
    render(<SettingsModal />);
    expect(within(screen.getByRole("navigation")).queryByRole("button", { name: "Identity" })).toBeNull();
  });

  it("closes on the close button", () => {
    render(<SettingsModal />);
    fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
    expect(useUi.getState().settingsOpen).toBe(false);
  });

  it("closes on Escape", () => {
    render(<SettingsModal />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().settingsOpen).toBe(false);
  });

  it("closes on a backdrop click", () => {
    const { container } = render(<SettingsModal />);
    const backdrop = container.firstElementChild as HTMLElement;
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(useUi.getState().settingsOpen).toBe(false);
  });

  it("keeps the modal open when a drag started inside the dialog ends on the backdrop", () => {
    const { container } = render(<SettingsModal />);
    const backdrop = container.firstElementChild as HTMLElement;
    // Press inside the panel, release on the backdrop (a text selection dragged
    // out of a field) — the click lands on the common ancestor, not a dismiss.
    fireEvent.mouseDown(screen.getByRole("dialog"));
    fireEvent.click(backdrop);
    expect(useUi.getState().settingsOpen).toBe(true);
  });

  it("does not self-dismiss while a confirm overlay is open", () => {
    // A delete/reset confirm renders as an App-level sibling; its Escape and
    // backdrop clicks must not also tear down Settings.
    useUi.setState({ confirm: { title: "Delete agent?", onConfirm: () => {} } });
    const { container } = render(<SettingsModal />);

    const backdrop = container.firstElementChild as HTMLElement;
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(useUi.getState().settingsOpen).toBe(true);
  });

  it("does not self-dismiss while the GitHub sign-in overlay is open", () => {
    useUi.setState({ githubSignin: { host: "github.com" } });
    const { container } = render(<SettingsModal />);

    const backdrop = container.firstElementChild as HTMLElement;
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(useUi.getState().settingsOpen).toBe(true);
  });

  it("hides the repository entry when no repository is open", () => {
    render(<SettingsModal />);
    expect(screen.queryByRole("button", { name: /Repository settings/ })).toBeNull();
  });

  it("the repository entry swaps to Repository settings", () => {
    useRepo.setState({
      summary: { path: "/w/backend", workdir: "/w/backend", headBranch: "main", headOid: "a", detached: false, unborn: false, isWorktree: false },
    });
    useUi.setState({ repoSettingsOpen: false });
    render(<SettingsModal />);
    fireEvent.click(screen.getByRole("button", { name: /Repository settings.*backend/ }));
    expect(useUi.getState().settingsOpen).toBe(false);
    expect(useUi.getState().repoSettingsOpen).toBe(true);
  });

  it("shows 'Back to <repo>' only for the repository it came from, and returns to Remotes", () => {
    const summary = { path: "/w/cadence", workdir: "/w/cadence", headBranch: "main", headOid: "a", detached: false, unborn: false, isWorktree: false };
    useRepo.setState({ summary });
    const from = { repoPath: "/w/cadence", repoName: "Siomkin/Cadence", remote: "origin", accountIdsBefore: [] };
    useUi.setState({ settingsReturn: from, repoSettingsOpen: false });
    const { unmount } = render(<SettingsModal />);
    fireEvent.click(screen.getByRole("button", { name: "Back to Siomkin/Cadence" }));
    expect(useUi.getState()).toMatchObject({
      settingsOpen: false,
      repoSettingsOpen: true,
      repoSettingsSection: "remotes",
      repoSettingsBindHint: from,
    });
    unmount();

    useUi.setState({ settingsOpen: true, settingsReturn: from });
    useRepo.setState({ summary: { ...summary, path: "/w/other", workdir: "/w/other" } });
    render(<SettingsModal />);
    expect(screen.queryByRole("button", { name: /Back to/ })).toBeNull();
  });

  it("shows no Back link when opened normally", () => {
    useUi.setState({ settingsReturn: null });
    render(<SettingsModal />);
    expect(screen.queryByRole("button", { name: /Back to/ })).toBeNull();
  });

  it("live-switches sidebar navigation, headings, and document lang without closing Settings", async () => {
    render(<SettingsModalWithLanguageSync />);

    const nav = within(screen.getByRole("navigation"));
    expect(nav.getByText("Settings")).toBeInTheDocument();
    expect(nav.getByRole("button", { name: "Appearance" })).toBeInTheDocument();

    const languageSelect = screen.getByRole("combobox", { name: "Language" });
    fireEvent.change(languageSelect, { target: { value: "zh-CN" } });

    await waitFor(() => {
      expect(nav.getByText("设置")).toBeInTheDocument();
      expect(nav.getByRole("button", { name: "外观" })).toBeInTheDocument();
      expect(nav.getByRole("button", { name: "键盘快捷键" })).toBeInTheDocument();
      expect(screen.getByText("外观与布局偏好设置。")).toBeInTheDocument();
      expect(document.documentElement.lang).toBe("zh-CN");
    });

    // Settings remains open and preference is persisted.
    expect(useUi.getState().settingsOpen).toBe(true);
    const persisted = JSON.parse(localStorage.getItem("gitlane.ui") ?? "{}") as {
      state?: { language?: string };
    };
    expect(persisted.state?.language).toBe("zh-CN");
  });

  it("closes on Escape without the close button", () => {
    render(<SettingsModal />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(useUi.getState().settingsOpen).toBe(false);
  });

  it("lets an IME composition's Escape pass, then closes on the next Escape", () => {
    // The Esc that cancels an in-progress composition is the text's own undo;
    // it must not tear down Settings and drop the draft with it.
    render(<SettingsModal />);
    const dialog = screen.getByRole("dialog");

    fireEvent.keyDown(dialog, { key: "Escape", isComposing: true });
    fireEvent.keyDown(dialog, { key: "Escape", keyCode: 229 });
    expect(useUi.getState().settingsOpen).toBe(true);

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(useUi.getState().settingsOpen).toBe(false);
  });

  it("includes the portaled identity AvatarSeedPicker in modal Tab navigation and restores trigger focus on close", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "default_git_identity") {
        return Promise.resolve({ name: "Alice", email: "alice@example.com" });
      }
      return Promise.resolve([]);
    });
    useIdentities.setState({
      defaultIdentity: { name: "Alice", email: "alice@example.com" },
    });
    useUi.setState({
      settingsOpen: true,
      settingsTab: "identities",
      commitAvatarStyle: "thumbs",
      identityAvatarSeeds: {},
    });

    render(<SettingsModal />);

    const trigger = await screen.findByRole("button", { name: "Seed" });
    trigger.focus();
    fireEvent.click(trigger);

    const seedInput = screen.getByRole("textbox", { name: "Custom avatar seed" });
    const randomBtn = screen.getByRole("button", { name: "Randomize avatar seed" });

    // Tab from trigger enters the portaled seed input rather than skipping it.
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(seedInput);

    // Tab inside the portaled popover advances to Random instead of bouncing to the modal.
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(randomBtn);

    // Shift+Tab returns to the seed input.
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(seedInput);

    // Escape closes only the popover and restores focus to the trigger.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Custom avatar seed" })).toBeNull();
    expect(useUi.getState().settingsOpen).toBe(true);
    expect(document.activeElement).toBe(trigger);

    // Reset to default also closes the popover and restores focus to the trigger.
    fireEvent.click(trigger);
    const reopenedInput = screen.getByRole("textbox", { name: "Custom avatar seed" });
    fireEvent.change(reopenedInput, { target: { value: "custom-seed" } });
    const resetBtn = screen.getByRole("button", { name: "Reset to default" });
    resetBtn.focus();
    fireEvent.click(resetBtn);
    expect(screen.queryByRole("textbox", { name: "Custom avatar seed" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
