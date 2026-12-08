import { afterEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { remoteApi } from "./remote";

afterEach(() => invokeMock.mockReset());

describe("remoteApi", () => {
  it("connects by locator and returns the host's home and git", async () => {
    invokeMock.mockResolvedValueOnce({
      origin: "ssh://devbox",
      home: "/home/me",
      git: "git version 2.53.0",
    });
    await expect(remoteApi.remoteConnect("ssh://devbox/srv/app")).resolves.toEqual({
      origin: "ssh://devbox",
      home: "/home/me",
      git: "git version 2.53.0",
    });
    expect(invokeMock).toHaveBeenCalledWith("remote_connect", { locator: "ssh://devbox/srv/app" });
  });

  it("tests a form's connection, key file, env and init command included, through its own command", async () => {
    const env = [{ key: "https_proxy", value: "http://127.0.0.1:7890" }];
    invokeMock.mockResolvedValueOnce({ origin: "ssh://devbox", home: null, git: null });
    await remoteApi.testSshConnection("ssh://devbox/", "~/.ssh/dev", env, ". /etc/setproxy");
    expect(invokeMock).toHaveBeenCalledWith("test_ssh_connection", {
      locator: "ssh://devbox/",
      identityFile: "~/.ssh/dev",
      env,
      initCommand: ". /etc/setproxy",
    });
  });

  it("lists the ssh questions still waiting", async () => {
    const prompt = { id: 3, origin: "ssh://devbox", prompt: "password: ", kind: "secret" };
    invokeMock.mockResolvedValueOnce([prompt]);
    await expect(remoteApi.listSshPrompts()).resolves.toEqual([prompt]);
    expect(invokeMock).toHaveBeenLastCalledWith("list_ssh_prompts");
  });

  it("lists, saves and deletes saved connections, applying defaults for omitted env/initCommand", async () => {
    const legacyWire = { name: "Work", host: "build.example", user: "me", port: null, identityFile: null };
    const work = { ...legacyWire, env: [], initCommand: null };
    invokeMock.mockResolvedValueOnce([legacyWire]);
    await expect(remoteApi.listSshConnections()).resolves.toEqual([work]);

    const configured = {
      ...work,
      env: [{ key: "https_proxy", value: "http://127.0.0.1:7890" }],
      initCommand: 'eval "$(setproxy)"',
    };
    invokeMock.mockResolvedValue([configured]);
    await remoteApi.saveSshConnection(null, configured);
    expect(invokeMock).toHaveBeenLastCalledWith("save_ssh_connection", {
      previousOrigin: null,
      connection: configured,
    });
    await remoteApi.deleteSshConnection("ssh://me@build.example");
    expect(invokeMock).toHaveBeenLastCalledWith("delete_ssh_connection", { origin: "ssh://me@build.example" });
    invokeMock.mockResolvedValueOnce([{ name: 1 }]);
    await expect(remoteApi.listSshConnections()).rejects.toThrow();
  });

  it("rejects a malformed connect response at the seam", async () => {
    invokeMock.mockResolvedValueOnce({ origin: 7 });
    await expect(remoteApi.remoteConnect("ssh://devbox/srv/app")).rejects.toThrow();
  });

  it("lists ssh hosts and disconnects by locator", async () => {
    invokeMock.mockResolvedValueOnce(["devbox", "ci"]);
    await expect(remoteApi.listSshHosts()).resolves.toEqual(["devbox", "ci"]);
    expect(invokeMock).toHaveBeenLastCalledWith("list_ssh_hosts");

    invokeMock.mockResolvedValueOnce(null);
    await remoteApi.remoteDisconnect("ssh://devbox/srv/app");
    expect(invokeMock).toHaveBeenLastCalledWith("remote_disconnect", {
      locator: "ssh://devbox/srv/app",
    });
  });
});
