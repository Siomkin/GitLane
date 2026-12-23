import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { BranchInfo, RemoteInfo } from "@/lib/api";
import { resolveText } from "@/lib/i18n";
import { useNotifications } from "@/store/notifications";
import { useRepo } from "@/store/repo";
import { MenuKind, remoteMenuOf, useUi } from "@/store/ui";
import { BranchContextMenu } from "./BranchContextMenu";
import { RemoteContextMenu } from "./RemoteContextMenu";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn().mockResolvedValue(null) }));

const URL = "https://github.com/org/repo.git";
const remote = (over: Partial<RemoteInfo> = {}): RemoteInfo => ({
  name: "origin",
  fetchUrl: URL,
  pushUrl: URL,
  isDefault: true,
  ...over,
});
const writeText = vi.fn();
const removeRemote = vi.fn();

const openRemoteMenu = (...remotes: RemoteInfo[]) => {
  useRepo.setState({ remotes });
  useUi.setState({ menu: { kind: MenuKind.Remote, state: { x: 1, y: 1, remote: remotes[0]?.name ?? "origin" } } });
  render(<RemoteContextMenu />);
};
const labels = () => screen.queryAllByRole("menuitem").map((item) => item.textContent);
const click = (name: string) => fireEvent.click(screen.getByRole("menuitem", { name }));

beforeEach(() => {
  writeText.mockReset();
  removeRemote.mockReset().mockResolvedValue("");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  useRepo.setState({ remotes: [], removeRemote });
  useUi.setState({ menu: null, navOpen: true, confirm: null, repoSettingsOpen: false, repoSettingsRemotesIntent: null });
  useNotifications.setState({ toasts: [] });
});

describe("RemoteContextMenu", () => {
  it("names the remote, marks the default, and shows its host", () => {
    openRemoteMenu(remote());
    expect(screen.getByText("origin")).toBeInTheDocument();
    expect(screen.getByText("default")).toBeInTheDocument();
    expect(screen.getByText("github.com")).toBeInTheDocument();
    expect(labels()).toEqual([
      "Edit remote URL…",
      "Add remote…",
      "Copy remote URL",
      "Manage remotes in settings…",
      "Remove remote…",
    ]);
  });

  it("omits the default badge for another remote", () => {
    openRemoteMenu(remote({ name: "upstream", isDefault: false }));
    expect(screen.queryByText("default")).not.toBeInTheDocument();
  });

  it.each([
    ["Edit remote URL…", { kind: "edit", remote: "origin" }],
    ["Add remote…", { kind: "add" }],
    ["Manage remotes in settings…", null],
  ])("%s opens the Remotes settings and closes the menu and navigator", (label, intent) => {
    openRemoteMenu(remote());
    click(label);
    expect(useUi.getState()).toMatchObject({
      menu: null,
      navOpen: false,
      repoSettingsOpen: true,
      repoSettingsSection: "remotes",
      repoSettingsRemotesIntent: intent,
    });
  });

  it("copies one URL, or fetch and push separately when they differ", () => {
    openRemoteMenu(remote({ pushUrl: "git@github.com:org/repo.git" }));
    expect(labels()).toEqual(expect.arrayContaining(["Copy remote fetch URL", "Copy remote push URL"]));
    expect(labels()).not.toContain("Copy remote URL");
    click("Copy remote push URL");
    expect(writeText).toHaveBeenCalledWith("git@github.com:org/repo.git");
    expect(useUi.getState().menu).toBeNull();
  });

  it.each([
    ["redacted", { fetchUrl: "https://***@github.com/org/repo.git", pushUrl: "https://***@github.com/org/repo.git" }],
    ["empty", { fetchUrl: "", pushUrl: "" }],
  ])("offers no copy row for a %s URL", (_, urls) => {
    openRemoteMenu(remote(urls));
    expect(labels().filter((label) => label?.startsWith("Copy"))).toEqual([]);
  });

  it("removes only after the confirm, and reports a failure", async () => {
    removeRemote.mockRejectedValue("locked");
    openRemoteMenu(remote({ name: "upstream" }));
    click("Remove remote…");
    const confirm = useUi.getState().confirm!;
    expect(resolveText(confirm.title)).toContain("upstream");
    expect(confirm.danger).toBe(true);
    expect(removeRemote).not.toHaveBeenCalled();

    act(() => confirm.onConfirm());
    expect(removeRemote).toHaveBeenCalledWith("upstream");
    await waitFor(() =>
      expect(useNotifications.getState().toasts.slice(-1)[0]?.title).toMatch(/Couldn't remove upstream: locked/),
    );
  });

  it("renders nothing for an unconfigured remote and releases the menu slot", () => {
    openRemoteMenu();
    expect(labels()).toEqual([]);
    expect(remoteMenuOf(useUi.getState())).toBeNull();
  });
});

describe("BranchContextMenu — remote group", () => {
  const branch = (over: Partial<BranchInfo>): BranchInfo => ({
    name: "team/tools/main",
    kind: "remote",
    target: "c1",
    isHead: false,
    upstream: null,
    remote: "team/tools",
    ...over,
  });
  const openBranchMenu = (info: BranchInfo) => {
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      branches: [info],
      worktrees: [],
      forge: null,
      remotes: [remote({ name: "team/tools" })],
    });
    useUi.setState({ menu: { kind: MenuKind.Context, state: { x: 1, y: 1, branch: info.name, isCurrent: false } } });
    render(<BranchContextMenu />);
  };

  it("targets the ref's own remote and never offers to remove it", () => {
    openBranchMenu(branch({}));
    expect(labels()).toEqual(expect.arrayContaining(["Edit remote URL…", "Add remote…", "Copy remote URL"]));
    expect(labels()).not.toContain("Remove remote…");
    click("Edit remote URL…");
    expect(useUi.getState().repoSettingsRemotesIntent).toEqual({ kind: "edit", remote: "team/tools" });
  });

  it.each([
    ["a local branch", branch({ name: "main", kind: "local", remote: null })],
    ["a ref no remote owns", branch({ name: "git-svn", remote: null })],
    ["a ref whose remote is gone", branch({ name: "gone/main", remote: "gone" })],
  ])("is absent for %s", (_, info) => {
    openBranchMenu(info);
    expect(labels()).not.toContain("Edit remote URL…");
  });
});
