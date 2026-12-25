import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { connectionOrigin, serverLoginOf, useRemoteSessions } from "./remoteSessions";

const WORK = {
  name: "Work",
  host: "build.example",
  user: "me",
  port: 2222,
  identityFile: null,
  env: [],
  initCommand: null,
};

beforeEach(() => {
  invokeMock.mockReset();
  useRemoteSessions.setState({ connections: [], prompts: [], reconnectingOrigins: {} });
});

describe("remoteSessions", () => {
  it("keeps the server's forge login per remote repository, and the last answer on failure", async () => {
    const login = {
      provider: "gh",
      host: "github.com",
      installed: true,
      supported: true,
      requiredVersion: null,
      login: "octocat",
    };
    invokeMock.mockResolvedValueOnce(login);
    await useRemoteSessions.getState().loadServerLogin("ssh://devbox/srv/app");
    expect(invokeMock).toHaveBeenCalledWith("remote_invoke", {
      command: "forge_server_login",
      args: { path: "ssh://devbox/srv/app" },
    });
    expect(serverLoginOf("ssh://devbox/srv/app")(useRemoteSessions.getState())).toEqual(login);

    // Held: asked once per connect, not by every component that shows it.
    await useRemoteSessions.getState().loadServerLogin("ssh://devbox/srv/app");
    expect(invokeMock).toHaveBeenCalledTimes(1);

    // A Retry asks again; a failure keeps the last answer.
    invokeMock.mockRejectedValueOnce({ kind: "remoteUnavailable", message: "lost" });
    await useRemoteSessions.getState().loadServerLogin("ssh://devbox/srv/app", true);
    expect(invokeMock).toHaveBeenCalledTimes(2);
    expect(serverLoginOf("ssh://devbox/srv/app")(useRemoteSessions.getState())?.login).toBe("octocat");

    // Losing the host drops the answer, so the next connect asks afresh.
    useRemoteSessions.getState().apply({ origin: "ssh://devbox", state: "disconnected" });
    expect(serverLoginOf("ssh://devbox/srv/app")(useRemoteSessions.getState())).toBeUndefined();
  });

  it("shares one server-login request between concurrent askers", async () => {
    useRemoteSessions.setState({ serverLogins: {} });
    let answer!: (value: unknown) => void;
    invokeMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const first = useRemoteSessions.getState().loadServerLogin("ssh://ci/repo");
    const second = useRemoteSessions.getState().loadServerLogin("ssh://ci/repo");
    answer({ provider: "gh", host: "github.com", installed: true, supported: true, requiredVersion: null, login: null });
    await Promise.all([first, second]);
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it("spells a connection's origin the way Rust's Locator does", () => {
    expect(connectionOrigin(WORK)).toBe("ssh://me@build.example:2222");
    expect(connectionOrigin({ host: "devbox", user: null, port: null })).toBe("ssh://devbox");
    expect(connectionOrigin({ host: "::1", user: null, port: 22 })).toBe("ssh://[::1]:22");
  });

  it("ends an unused session but leaves one an open tab still needs", async () => {
    const { releaseUnused } = useRemoteSessions.getState();
    invokeMock.mockResolvedValue(undefined);
    await releaseUnused("ssh://devbox", ["ssh://devbox/srv/app"]);
    expect(invokeMock).not.toHaveBeenCalled();
    await releaseUnused("ssh://devbox", ["/local", "ssh://devbox2/x"]);
    expect(invokeMock).toHaveBeenCalledWith("remote_disconnect", { locator: "ssh://devbox/" });
  });

  it("picks up questions still waiting after a reload, once each", async () => {
    const prompt = { id: 7, origin: "ssh://devbox", prompt: "password: ", kind: "secret" as const };
    useRemoteSessions.getState().addPrompt(prompt);
    invokeMock.mockResolvedValueOnce([prompt, { ...prompt, id: 8 }]);
    await useRemoteSessions.getState().loadPrompts();
    expect(useRemoteSessions.getState().prompts.map((p) => p.id)).toEqual([7, 8]);
  });

  it("disconnects and reconnects an origin while tracking reconnectingOrigins", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await useRemoteSessions.getState().disconnect("ssh://devbox");
    expect(invokeMock).toHaveBeenCalledWith("remote_disconnect", { locator: "ssh://devbox/" });

    let finishConnect!: (value: unknown) => void;
    invokeMock.mockResolvedValueOnce(undefined);
    invokeMock.mockReturnValueOnce(new Promise((resolve) => (finishConnect = resolve)));

    const pending = useRemoteSessions.getState().reconnect("ssh://devbox");
    expect(useRemoteSessions.getState().reconnectingOrigins["ssh://devbox"]).toBe(true);
    finishConnect({ origin: "ssh://devbox", home: "/home/me", git: "git version 2.53.0" });
    await expect(pending).resolves.toEqual({ origin: "ssh://devbox", home: "/home/me", git: "git version 2.53.0" });
    expect(useRemoteSessions.getState().reconnectingOrigins["ssh://devbox"]).toBeUndefined();
    expect(invokeMock).toHaveBeenNthCalledWith(2, "remote_disconnect", { locator: "ssh://devbox/" });
    expect(invokeMock).toHaveBeenNthCalledWith(3, "remote_connect", { locator: "ssh://devbox/" });
  });

  it("clears reconnectingOrigins even when reconnect fails", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    invokeMock.mockRejectedValueOnce({ kind: "sshInitCommandFailed", message: "init failed" });
    await expect(useRemoteSessions.getState().reconnect("ssh://devbox")).rejects.toThrow("init failed");
    expect(useRemoteSessions.getState().reconnectingOrigins["ssh://devbox"]).toBeUndefined();
  });
});
