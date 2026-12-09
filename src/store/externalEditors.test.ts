import { describe, it, expect, beforeEach, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { ExternalEditor } from "@/lib/api";
import {
  getAvailableEditors,
  LAST_EXTERNAL_EDITOR_KEY,
  useExternalEditors,
} from "./externalEditors";

const editor = (
  id: string,
  overrides: Partial<ExternalEditor> = {},
): ExternalEditor => ({
  id,
  name: id,
  command: `${id} {file}`,
  enabled: true,
  builtin: true,
  available: true,
  ...overrides,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  invokeMock.mockReset();
  localStorage.clear();
  useExternalEditors.setState({
    editors: [],
    loading: false,
    loaded: false,
    error: null,
    lastUsedEditorId: null,
  });
});

describe("useExternalEditors", () => {
  it("loads editors, sets loaded=true, and dedupes overlapping loads", async () => {
    const listed = [editor("vscode", { resolvedPath: "/usr/local/bin/code" })];
    const slowGet = deferred<ExternalEditor[]>();
    invokeMock.mockImplementation((cmd: string) =>
      cmd === "external_editors_get" ? slowGet.promise : Promise.resolve([]),
    );

    const first = useExternalEditors.getState().load();
    const second = useExternalEditors.getState().load();
    expect(useExternalEditors.getState().loading).toBe(true);
    expect(invokeMock).toHaveBeenCalledTimes(1);

    slowGet.resolve(listed);
    await Promise.all([first, second]);

    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(useExternalEditors.getState().editors).toEqual(listed);
    expect(useExternalEditors.getState().loaded).toBe(true);
    expect(useExternalEditors.getState().loading).toBe(false);
    expect(useExternalEditors.getState().error).toBeNull();
  });

  it("captures load errors without marking loaded", async () => {
    invokeMock.mockRejectedValueOnce(new Error("read failed"));

    await useExternalEditors.getState().load();

    expect(useExternalEditors.getState().error).toBe("read failed");
    expect(useExternalEditors.getState().loaded).toBe(false);
    expect(useExternalEditors.getState().loading).toBe(false);
  });

  it("wires save and reset, preventing stale in-flight load from overwriting save", async () => {
    const stale = [editor("stale")];
    const saved = [editor("zed")];
    const defaults = [editor("vscode")];
    const slowGet = deferred<ExternalEditor[]>();
    let getCalls = 0;

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "external_editors_get") {
        return getCalls++ === 0 ? slowGet.promise : Promise.resolve(saved);
      }
      if (cmd === "external_editors_set") return Promise.resolve();
      if (cmd === "external_editors_reset") return Promise.resolve(defaults);
      return Promise.resolve([]);
    });

    const loadP = useExternalEditors.getState().load();
    await useExternalEditors.getState().save(saved);
    expect(invokeMock).toHaveBeenCalledWith("external_editors_set", { editors: saved });
    expect(useExternalEditors.getState().editors).toEqual(saved);
    expect(useExternalEditors.getState().loaded).toBe(true);

    slowGet.resolve(stale);
    await loadP;
    expect(useExternalEditors.getState().editors).toEqual(saved);
    expect(useExternalEditors.getState().loading).toBe(false);

    invokeMock.mockClear();
    await useExternalEditors.getState().reset();
    expect(invokeMock.mock.calls.map(([cmd]) => cmd)).toEqual(["external_editors_reset"]);
    expect(useExternalEditors.getState().editors).toEqual(defaults);
  });

  it("probes a single editor command", async () => {
    invokeMock.mockResolvedValueOnce({
      available: true,
      resolvedPath: "/Applications/Zed.app/Contents/MacOS/cli",
    });

    const result = await useExternalEditors.getState().probe("zed {file}");

    expect(invokeMock).toHaveBeenCalledWith("external_editor_probe", {
      command: "zed {file}",
    });
    expect(result).toEqual({
      available: true,
      resolvedPath: "/Applications/Zed.app/Contents/MacOS/cli",
    });
  });

  it("records lastUsedEditorId in state and localStorage and restores it on init", async () => {
    useExternalEditors.getState().recordLastUsed("zed");

    expect(useExternalEditors.getState().lastUsedEditorId).toBe("zed");
    expect(localStorage.getItem(LAST_EXTERNAL_EDITOR_KEY)).toBe("zed");

    vi.resetModules();
    const { useExternalEditors: reimported } = await import("./externalEditors");
    expect(reimported.getState().lastUsedEditorId).toBe("zed");
  });

  it("tolerates localStorage failures when recording lastUsedEditorId", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    useExternalEditors.getState().recordLastUsed("cursor");
    expect(useExternalEditors.getState().lastUsedEditorId).toBe("cursor");

    spy.mockRestore();
  });
});

describe("getAvailableEditors", () => {
  const catalog = [
    editor("vscode", { enabled: true, available: true }),
    editor("disabled-ed", { enabled: false, available: true }),
    editor("missing-ed", { enabled: true, available: false }),
    editor("cursor", { enabled: true, available: true }),
    editor("zed", { enabled: true, available: true }),
  ];

  it("filters to enabled and available editors", () => {
    expect(getAvailableEditors(catalog, null).map((e) => e.id)).toEqual([
      "vscode",
      "cursor",
      "zed",
    ]);
  });

  it("promotes lastUsedEditorId to the front while keeping remaining order", () => {
    expect(getAvailableEditors(catalog, "zed").map((e) => e.id)).toEqual([
      "zed",
      "vscode",
      "cursor",
    ]);
  });

  it("keeps original order when lastUsedEditorId is disabled, unavailable, or unknown", () => {
    expect(getAvailableEditors(catalog, "disabled-ed").map((e) => e.id)).toEqual([
      "vscode",
      "cursor",
      "zed",
    ]);
    expect(getAvailableEditors(catalog, "missing-ed").map((e) => e.id)).toEqual([
      "vscode",
      "cursor",
      "zed",
    ]);
    expect(getAvailableEditors(catalog, "unknown").map((e) => e.id)).toEqual([
      "vscode",
      "cursor",
      "zed",
    ]);
  });
});
