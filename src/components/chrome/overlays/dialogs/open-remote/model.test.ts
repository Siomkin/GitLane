import { describe, expect, it } from "vitest";
import {
  childOf,
  connectionBadges,
  connectionOf,
  crumbsOf,
  EMPTY_FORM,
  envProblem,
  formOf,
  formProblem,
  initCommandProblem,
  MAX_ENV_KEY_BYTES,
  MAX_ENV_VALUE_BYTES,
  MAX_ENV_VARS,
  MAX_INIT_COMMAND_BYTES,
  parentOf,
  pathProblem,
  splitDestination,
  visibleFormProblem,
} from "./model";

const form = (over: Partial<typeof EMPTY_FORM>) => ({ ...EMPTY_FORM, name: "Work", ...over });

describe("open-remote connection form", () => {
  it("accepts an alias, user@host, a port and a key path; refuses options and junk", () => {
    expect(formProblem(form({ host: "devbox" }), { needName: true })).toBeNull();
    expect(formProblem(form({ host: "me@build.example", port: "2222", identityFile: "~/.ssh/id" }), { needName: true })).toBeNull();
    expect(formProblem(form({ host: "-oProxyCommand=x" }), { needName: true })).not.toBeNull();
    expect(formProblem(form({ host: "dev box" }), { needName: true })).not.toBeNull();
    expect(formProblem(form({ host: "devbox", port: "70000" }), { needName: true })).not.toBeNull();
    expect(formProblem(form({ host: "devbox", identityFile: "-i" }), { needName: true })).not.toBeNull();
    expect(formProblem(form({ host: "devbox", identityFile: "keys/id" }), { needName: true })).not.toBeNull();
    expect(formProblem(form({ name: "", host: "devbox" }), { needName: true })).not.toBeNull();
    expect(formProblem(form({ name: "", host: "devbox" }), { needName: false })).toBeNull();
  });

  it("validates env vars with case-sensitive POSIX keys, no duplicates/newlines/NUL, and size bounds", () => {
    expect(
      envProblem([
        { key: "http_proxy", value: "http://127.0.0.1:7890" },
        { key: "HTTP_PROXY", value: "http://127.0.0.1:7891" },
        { key: "_EMPTY_OK", value: "" },
        { key: "", value: "" },
      ]),
    ).toBeNull();
    expect(envProblem([{ key: "", value: "orphan" }])).not.toBeNull();
    expect(envProblem([{ key: "1BAD", value: "x" }])).not.toBeNull();
    expect(envProblem([{ key: " BAD", value: "x" }])).not.toBeNull();
    expect(envProblem([{ key: "BAD-KEY", value: "x" }])).not.toBeNull();
    expect(
      envProblem([
        { key: "https_proxy", value: "http://a" },
        { key: "https_proxy", value: "http://b" },
      ]),
    ).not.toBeNull();
    expect(envProblem([{ key: "A", value: "line1\nline2" }])).not.toBeNull();
    expect(envProblem([{ key: "A", value: "line1\rline2" }])).not.toBeNull();
    expect(envProblem([{ key: "A", value: "a\0b" }])).not.toBeNull();
    expect(envProblem([{ key: "A".repeat(MAX_ENV_KEY_BYTES + 1), value: "x" }])).not.toBeNull();
    expect(envProblem([{ key: "A", value: "x".repeat(MAX_ENV_VALUE_BYTES + 1) }])).not.toBeNull();

    const tooMany = Array.from({ length: MAX_ENV_VARS + 1 }, (_, i) => ({ key: `K_${i}`, value: "1" }));
    expect(envProblem(tooMany)).not.toBeNull();
  });

  it("validates initCommand NUL/size and combined 24 KiB remote command cap", () => {
    expect(initCommandProblem("")).toBeNull();
    expect(initCommandProblem("   \n  ")).toBeNull();
    expect(initCommandProblem('. /etc/setproxy\neval "$(setproxy)"')).toBeNull();
    expect(initCommandProblem("echo hi\0bad")).not.toBeNull();
    expect(initCommandProblem("a".repeat(MAX_INIT_COMMAND_BYTES + 1))).not.toBeNull();

    // Six 4000-byte env vars exceed the 24 KiB base64-encoded command cap.
    const bigEnv = Array.from({ length: 6 }, (_, i) => ({ key: `BIG_${i}`, value: "x".repeat(4000) }));
    expect(formProblem(form({ host: "devbox", env: bigEnv }), { needName: false })).not.toBeNull();
    expect(formProblem(form({ host: "devbox", initCommand: ". /etc/setproxy" }), { needName: false })).toBeNull();
  });

  it("surfaces field errors even when name is empty, while staying quiet on an empty new form", () => {
    expect(visibleFormProblem(EMPTY_FORM, { editing: false })).toBeNull();
    expect(visibleFormProblem({ ...EMPTY_FORM, host: "-oProxyCommand=x" }, { editing: false })).not.toBeNull();
    expect(visibleFormProblem({ ...EMPTY_FORM, env: [{ key: "1BAD", value: "x" }] }, { editing: false })).not.toBeNull();
    expect(visibleFormProblem({ ...EMPTY_FORM, initCommand: "bad\0cmd" }, { editing: false })).not.toBeNull();
    expect(visibleFormProblem({ ...EMPTY_FORM, port: "99999" }, { editing: false })).not.toBeNull();
    expect(visibleFormProblem({ ...EMPTY_FORM, host: "devbox" }, { editing: true })).not.toBeNull();
  });

  it("round-trips a connection including env and initCommand through the form", () => {
    const connection = {
      name: "Work",
      host: "build.example",
      user: "me",
      port: 2222,
      identityFile: "~/.ssh/id",
      env: [
        { key: "https_proxy", value: "http://127.0.0.1:7890" },
        { key: "NO_PROXY", value: "localhost,.corp" },
      ],
      initCommand: ". /etc/setproxy",
    };
    expect(formOf(connection)).toEqual({
      name: "Work",
      host: "me@build.example",
      port: "2222",
      identityFile: "~/.ssh/id",
      env: [
        { key: "https_proxy", value: "http://127.0.0.1:7890" },
        { key: "NO_PROXY", value: "localhost,.corp" },
      ],
      initCommand: ". /etc/setproxy",
    });
    expect(connectionOf(formOf(connection))).toEqual(connection);
    expect(
      connectionOf(
        form({
          host: " devbox ",
          env: [{ key: "", value: "" }],
          initCommand: "   ",
        }),
      ),
    ).toEqual({
      name: "Work",
      host: "devbox",
      user: null,
      port: null,
      identityFile: null,
      env: [],
      initCommand: null,
    });
    expect(splitDestination("a@b@c")).toEqual({ user: "a@b", host: "c" });
  });

  it("formats concise badges for saved connections", () => {
    expect(connectionBadges({ env: [], initCommand: null })).toEqual([]);
    expect(connectionBadges({ env: [{ key: "https_proxy", value: "http://127.0.0.1:7890" }], initCommand: null })).toEqual([
      "1 env var",
    ]);
    expect(
      connectionBadges({
        env: [
          { key: "http_proxy", value: "http://127.0.0.1:7890" },
          { key: "https_proxy", value: "http://127.0.0.1:7890" },
        ],
        initCommand: ". /etc/setproxy",
      }),
    ).toEqual(["2 env vars", "init command"]);
    expect(connectionBadges({ env: [], initCommand: ". /etc/setproxy" })).toEqual(["init command"]);
  });
});

describe("open-remote folder steps", () => {
  it("needs an absolute server path without ~", () => {
    expect(pathProblem("/srv/app")).toBeNull();
    expect(pathProblem("srv/app")).not.toBeNull();
    expect(pathProblem("~/app")).not.toBeNull();
    expect(pathProblem("/~/app")).not.toBeNull();
  });

  it("walks up, down and along the breadcrumb", () => {
    expect(parentOf("/home/me/projects")).toBe("/home/me");
    expect(parentOf("/home")).toBe("/");
    expect(parentOf("/")).toBe("/");
    expect(childOf("/", "home")).toBe("/home");
    expect(childOf("/home/me/", "app")).toBe("/home/me/app");
    expect(crumbsOf("/home/me")).toEqual([
      { label: "/", path: "/" },
      { label: "home", path: "/home" },
      { label: "me", path: "/home/me" },
    ]);
  });
});
