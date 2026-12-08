import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import type { SshConnection } from "@/lib/api";
import { useRemoteSessions } from "@/store/remoteSessions";
import { useRepo } from "@/store/repo";
import { SshConnectionsPanel } from "./SshConnectionsPanel";

const WORK: SshConnection = {
  name: "Work laptop",
  host: "build.example",
  user: "me",
  port: 2222,
  identityFile: "~/.ssh/work",
  env: [
    { key: "http_proxy", value: "http://127.0.0.1:7890" },
    { key: "https_proxy", value: "http://127.0.0.1:7890" },
  ],
  initCommand: ". /etc/setproxy",
};

const ORIGIN = "ssh://me@build.example:2222";

beforeEach(() => {
  useRepo.setState({ summary: null, missingRepo: null, loadRepo: vi.fn().mockResolvedValue(undefined) });
  useRemoteSessions.setState({
    connections: [WORK],
    byOrigin: {},
    reconnectingOrigins: {},
    loadConnections: vi.fn().mockResolvedValue(undefined),
    deleteConnection: vi.fn().mockResolvedValue(undefined),
    saveConnection: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
    reconnect: vi.fn().mockResolvedValue({ origin: ORIGIN, home: "/home/me", git: "git version 2.53.0" }),
  });
});

describe("SshConnectionsPanel", () => {
  it("lists saved connections with address, key, and env/init badges, and removes one", () => {
    render(<SshConnectionsPanel />);
    const list = screen.getByRole("list", { name: "SSH connections" });
    expect(within(list).getByText("Work laptop")).toBeInTheDocument();
    expect(within(list).getByText("me@build.example:2222 · ~/.ssh/work")).toBeInTheDocument();
    expect(within(list).getByText("2 env vars")).toBeInTheDocument();
    expect(within(list).getByText("init command")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove Work laptop" }));
    expect(useRemoteSessions.getState().deleteConnection).toHaveBeenCalledWith(ORIGIN);
  });

  it("edits a disconnected connection without showing a reconnect notice", async () => {
    render(<SshConnectionsPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByPlaceholderText("user@hostname")).toHaveValue("me@build.example");
    expect(screen.queryByText(/currently connected/)).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Work laptop"), { target: { value: "Build box" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(useRemoteSessions.getState().saveConnection).toHaveBeenCalledWith(ORIGIN, {
        ...WORK,
        name: "Build box",
      }),
    );
    expect(await screen.findByRole("list", { name: "SSH connections" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reconnect now" })).toBeNull();
    expect(useRemoteSessions.getState().disconnect).not.toHaveBeenCalled();
    expect(useRemoteSessions.getState().reconnect).not.toHaveBeenCalled();
  });

  it("keeps an active session open on save and lets the user Reconnect now, refreshing the active tab", async () => {
    const loadRepo = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({
      summary: {
        path: `${ORIGIN}/srv/app`,
        workdir: `${ORIGIN}/srv/app`,
        headBranch: "main",
        headOid: null,
        detached: false,
        unborn: false,
        isWorktree: false,
      },
      loadRepo,
    });
    useRemoteSessions.setState({ byOrigin: { [ORIGIN]: { state: "connected" } } });

    render(<SshConnectionsPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByText(/This host is currently connected/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved Work laptop")).toBeInTheDocument();
    expect(screen.getByText(/Environment and startup changes take effect on next connect\./)).toBeInTheDocument();
    expect(useRemoteSessions.getState().disconnect).not.toHaveBeenCalled();
    expect(useRemoteSessions.getState().reconnect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Reconnect now" }));
    await waitFor(() => expect(useRemoteSessions.getState().reconnect).toHaveBeenCalledWith(ORIGIN));
    await waitFor(() => expect(loadRepo).toHaveBeenCalledWith(`${ORIGIN}/srv/app`));
    expect(screen.queryByRole("button", { name: "Reconnect now" })).toBeNull();
  });

  it("reloads a disconnected missingRepo tab on the same origin after Reconnect now", async () => {
    const loadRepo = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ summary: null, missingRepo: { path: `${ORIGIN}/srv/app`, kind: "disconnected" }, loadRepo });
    useRemoteSessions.setState({ byOrigin: { [ORIGIN]: { state: "connected" } } });

    render(<SshConnectionsPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reconnect now" }));

    await waitFor(() => expect(useRemoteSessions.getState().reconnect).toHaveBeenCalledWith(ORIGIN));
    await waitFor(() => expect(loadRepo).toHaveBeenCalledWith(`${ORIGIN}/srv/app`));
  });

  it("shows an inline error when Reconnect now fails and supports dismissing the notice", async () => {
    useRemoteSessions.setState({
      byOrigin: { [ORIGIN]: { state: "connected" } },
      reconnect: vi.fn().mockRejectedValue(new Error("Init command exited with status 1")),
    });

    render(<SshConnectionsPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reconnect now" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Init command exited with status 1");
    expect(screen.getByRole("button", { name: "Reconnect now" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(screen.queryByRole("button", { name: "Reconnect now" })).toBeNull();
  });

  it("starts empty with a way to add one", () => {
    useRemoteSessions.setState({ connections: [] });
    render(<SshConnectionsPanel />);
    expect(screen.getByText("No saved connections yet.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add SSH connection" }));
    expect(screen.getByText("ADD SSH CONNECTION")).toBeInTheDocument();
  });
});
