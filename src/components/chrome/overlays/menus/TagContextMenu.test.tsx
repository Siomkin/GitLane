import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { RepoSummary } from "@/lib/api";
import { emptyIpcInvoke } from "@/test/ipcFixtures";
import { useRepo } from "@/store/repo";
import { emptyRemoteTags } from "@/store/repo/types";
import { MenuKind, useUi } from "@/store/ui";
import { TagContextMenu } from "./TagContextMenu";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const A = "a".repeat(40);
const B = "b".repeat(40);

const summary: RepoSummary = {
  path: "/repo",
  workdir: "/repo",
  headBranch: "main",
  headOid: A,
  detached: false,
  unborn: false,
  isWorktree: false,
};

function openTagMenu(name = "v1.0.0", refOid = A, sha = A) {
  useUi.getState().openMenu({
    kind: MenuKind.Tag,
    state: { x: 100, y: 100, name, sha, refOid },
  });
}

describe("TagContextMenu", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockImplementation(emptyIpcInvoke);
    useUi.getState().closeOverlays();
    useRepo.setState({
      summary,
      remotes: [
        {
          name: "origin",
          fetchUrl: "https://example.com/org/repo.git",
          pushUrl: "https://example.com/org/repo.git",
          isDefault: true,
        },
      ],
      remoteTags: emptyRemoteTags,
    });
  });

  it("lazily triggers refreshRemoteTags when opened in idle state", () => {
    const refreshSpy = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ refreshRemoteTags: refreshSpy });
    openTagMenu();
    render(<TagContextMenu />);
    expect(refreshSpy).toHaveBeenCalledTimes(1);
  });

  it("shows local-only status header and emphasizes Push only for localOnly tags", () => {
    useRepo.setState({
      remoteTags: {
        remote: "origin",
        status: "ready",
        tags: {},
        truncated: false,
        pushMatchesFetch: true,
        checkedAt: 1,
        error: null,
      },
    });
    openTagMenu("v1.4.0");
    render(<TagContextMenu />);

    expect(screen.getByText("Local only — not on origin")).toBeTruthy();
    const pushItem = screen.getByRole("menuitem", { name: "Push tag to origin" });
    expect(pushItem).toHaveAttribute("data-emphasis", "accent");
  });

  it("shows synced status header without emphasizing Push", () => {
    useRepo.setState({
      remoteTags: {
        remote: "origin",
        status: "ready",
        tags: { "v1.4.0": { oid: A, peeledOid: null } },
        truncated: false,
        pushMatchesFetch: true,
        checkedAt: 1,
        error: null,
      },
    });
    openTagMenu("v1.4.0");
    render(<TagContextMenu />);

    expect(screen.getByText("Pushed to origin")).toBeTruthy();
    const pushItem = screen.getByRole("menuitem", { name: "Push tag to origin" });
    expect(pushItem).not.toHaveAttribute("data-emphasis");
  });

  it("shows divergence warning with push-rejection explanation and does NOT emphasize Push", () => {
    useRepo.setState({
      remoteTags: {
        remote: "origin",
        status: "ready",
        tags: { "v1.4.0": { oid: B, peeledOid: null } },
        truncated: false,
        pushMatchesFetch: true,
        checkedAt: 1,
        error: null,
      },
    });
    openTagMenu("v1.4.0", A, A);
    render(<TagContextMenu />);

    expect(screen.getByText("Diverged from origin")).toBeTruthy();
    expect(screen.getByText(/normal push will be rejected/i)).toBeTruthy();
    const pushItem = screen.getByRole("menuitem", { name: "Push tag to origin" });
    expect(pushItem).not.toHaveAttribute("data-emphasis");
  });

  it("offers Retry in error state and forces a refresh when clicked", () => {
    const refreshSpy = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({
      refreshRemoteTags: refreshSpy,
      remoteTags: {
        remote: "origin",
        status: "error",
        tags: null,
        truncated: false,
        pushMatchesFetch: false,
        checkedAt: 1,
        error: "offline",
      },
    });
    openTagMenu("v1.4.0");
    render(<TagContextMenu />);

    expect(screen.getByText("Couldn't check origin")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refreshSpy).toHaveBeenCalledWith({ force: true });
  });
});
