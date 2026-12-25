import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { RemoteHost, SshConnection } from "@/lib/api";
import { useRemoteSessions } from "@/store/remoteSessions";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { OpenRemoteDialog } from "./OpenRemoteDialog";

const WORK: SshConnection = {
  name: "Work laptop",
  host: "build.example",
  user: "me",
  port: null,
  identityFile: "~/.ssh/work",
  env: [
    { key: "http_proxy", value: "http://127.0.0.1:7890" },
    { key: "https_proxy", value: "http://127.0.0.1:7890" },
  ],
  initCommand: ". /etc/setproxy",
};

function raise(onOpen = vi.fn()) {
  useUi.getState().openOpenRemote({ onOpen });
  render(<OpenRemoteDialog />);
  return onOpen;
}

const hosts = () => screen.getByRole("list", { name: "Hosts" });

beforeEach(() => {
  invokeMock.mockReset();
  // The browser lists `/home/me` over the remote session.
  invokeMock.mockImplementation(async (cmd: string, args: { command?: string; args?: { path?: string } }) =>
    cmd === "remote_invoke" && args.command === "list_directory" && args.args?.path === "ssh://me@build.example/home/me"
      ? [
          { name: "app", isRepo: true, readable: true },
          { name: "secret", isRepo: false, readable: false },
        ]
      : [],
  );
  useUi.setState({ openRemote: null });
  useRepo.setState({ openPaths: [] });
  useRemoteSessions.setState({
    byOrigin: {},
    sshHosts: [],
    connections: [],
    loadSshHosts: vi.fn(async () => useRemoteSessions.setState({ sshHosts: ["devbox", "build.example"] })),
    loadConnections: vi.fn(async () => useRemoteSessions.setState({ connections: [WORK] })),
    saveConnection: vi.fn(async (_prev, c: SshConnection) => useRemoteSessions.setState({ connections: [c] })),
    connect: vi.fn().mockResolvedValue({ origin: "ssh://me@build.example", home: "/home/me", git: "git version 2.53.0" }),
    testConnection: vi.fn().mockResolvedValue({ origin: "ssh://me@devbox", home: "/home/me", git: "git version 2.53.0" }),
    releaseUnused: vi.fn().mockResolvedValue(undefined),
  });
});

describe("OpenRemoteDialog", () => {
  it("closing while browsing ends a session nothing else uses", async () => {
    raise();
    fireEvent.click(await within(hosts()).findByText("Work laptop"));
    await screen.findByRole("list", { name: "Folders" });
    fireEvent.click(screen.getByRole("button", { name: "Change host" }));
    expect(useRemoteSessions.getState().releaseUnused).toHaveBeenCalledWith("ssh://me@build.example", []);
  });

  it("adds a connection: test uses the form's key, env and init command and saves nothing, save connects", async () => {
    raise();
    fireEvent.click(await within(hosts()).findByRole("button", { name: /Add SSH connection/ }));
    expect(screen.getByText(/Do not store passwords, proxy URL credentials/)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Work laptop"), { target: { value: "Devbox" } });
    fireEvent.change(screen.getByPlaceholderText("user@hostname"), { target: { value: "me@devbox" } });
    fireEvent.change(screen.getByPlaceholderText("~/.ssh/server_key"), { target: { value: "~/.ssh/dev" } });
    fireEvent.click(screen.getByRole("button", { name: "Add variable" }));
    fireEvent.change(screen.getByLabelText("Variable name"), { target: { value: "https_proxy" } });
    fireEvent.change(screen.getByLabelText("Variable value"), { target: { value: "http://127.0.0.1:7890" } });
    fireEvent.change(screen.getByLabelText("Pre-agent init command (optional)"), { target: { value: ". /etc/setproxy" } });

    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByText("Connected · git version 2.53.0")).toBeInTheDocument();
    expect(useRemoteSessions.getState().testConnection).toHaveBeenCalledWith(
      "ssh://me@devbox/",
      "~/.ssh/dev",
      [{ key: "https_proxy", value: "http://127.0.0.1:7890" }],
      ". /etc/setproxy",
    );
    expect(useRemoteSessions.getState().connect).not.toHaveBeenCalled();
    expect(useRemoteSessions.getState().saveConnection).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Add SSH connection" }));
    await waitFor(() =>
      expect(useRemoteSessions.getState().saveConnection).toHaveBeenCalledWith(null, {
        name: "Devbox",
        host: "devbox",
        user: "me",
        port: null,
        identityFile: "~/.ssh/dev",
        env: [{ key: "https_proxy", value: "http://127.0.0.1:7890" }],
        initCommand: ". /etc/setproxy",
      }),
    );
    await waitFor(() => expect(useRemoteSessions.getState().connect).toHaveBeenLastCalledWith("ssh://me@devbox/"));
  });

  it("ends the session when the dialog closes while it is still connecting", async () => {
    let finish: (value: RemoteHost) => void = () => {};
    useRemoteSessions.setState({ connect: vi.fn(() => new Promise<RemoteHost>((resolve) => (finish = resolve))) });
    raise();
    fireEvent.click(await within(hosts()).findByText("Work laptop"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(useUi.getState().openRemote).toBeNull();
    await act(async () => finish({ origin: "ssh://me@build.example", home: "/home/me", git: null }));
    expect(useRemoteSessions.getState().releaseUnused).toHaveBeenCalledWith("ssh://me@build.example", []);
  });
});
