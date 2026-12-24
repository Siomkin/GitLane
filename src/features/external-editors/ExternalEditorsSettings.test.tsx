import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { EditorProbeResult, ExternalEditor } from "@/lib/api";
import { resolveText } from "@/lib/i18n";
import { useExternalEditors } from "@/store/externalEditors";
import { useNotifications } from "@/store/notifications";
import { useUi } from "@/store/ui";
import { ExternalEditorsSettings } from "./ExternalEditorsSettings";

const editor = (over: Partial<ExternalEditor> = {}): ExternalEditor => ({
  id: "vscode",
  name: "VS Code",
  command: "code --goto {file}:{line}",
  enabled: true,
  builtin: true,
  available: true,
  resolvedPath: "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
  ...over,
});

const PRESETS: ExternalEditor[] = [
  editor(),
  editor({
    id: "zed",
    name: "Zed",
    command: "zed {file}:{line}",
    available: false,
    resolvedPath: undefined,
  }),
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function stubBackend(initial: ExternalEditor[] = PRESETS) {
  let stored = initial;
  invokeMock.mockImplementation((command: string, args?: Record<string, unknown>) => {
    if (command === "external_editors_get") return Promise.resolve(stored);
    if (command === "external_editors_set") {
      stored = (args?.editors as ExternalEditor[]) ?? stored;
      return Promise.resolve();
    }
    if (command === "external_editors_reset") {
      stored = initial;
      return Promise.resolve(initial);
    }
    if (command === "external_editor_probe") {
      return Promise.resolve({ available: true, resolvedPath: "/usr/local/bin/custom" });
    }
    return Promise.resolve();
  });
}

async function openEditorRow(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: `Edit ${name}` }));
}

beforeEach(() => {
  invokeMock.mockReset();
  useExternalEditors.setState({
    editors: PRESETS,
    loading: false,
    loaded: true,
    error: null,
    lastUsedEditorId: null,
  });
  useUi.setState({ confirm: null });
  useNotifications.setState({ toasts: [] });
});

describe("ExternalEditorsSettings", () => {
  it("renders built-in presets, availability badges, menu order preview, and no Save editors button", async () => {
    useExternalEditors.setState({ lastUsedEditorId: "vscode" });
    stubBackend();
    render(<ExternalEditorsSettings />);

    expect(await screen.findByRole("button", { name: "Edit VS Code" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Zed" })).toBeInTheDocument();
    expect(screen.getAllByText("Built-in")).toHaveLength(2);
    expect(screen.getByText("Detected")).toHaveAttribute(
      "title",
      "Resolved to /Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
    );
    expect(screen.getByText("Not found")).toBeInTheDocument();
    expect(screen.getByText("Context menu order (last used appears first)")).toBeInTheDocument();
    expect(screen.getByText(/Last used/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save editors/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset to defaults" })).toBeInTheDocument();
  });

  it("toggles enabled state and persists immediately", async () => {
    stubBackend();
    render(<ExternalEditorsSettings />);

    const toggle = await screen.findByRole("switch", { name: "Disable VS Code" });
    fireEvent.click(toggle);

    expect(screen.getByRole("switch", { name: "Enable VS Code" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("external_editors_set", {
        editors: expect.arrayContaining([
          expect.objectContaining({ id: "vscode", enabled: false }),
        ]),
      }),
    );
  });

  it("does not save another row's unfinished edit when a row is toggled", async () => {
    stubBackend();
    render(<ExternalEditorsSettings />);
    await openEditorRow("VS Code");
    const command = screen.getByLabelText("Editor command template");
    fireEvent.change(command, { target: { value: "code-ins" } });

    fireEvent.click(screen.getByRole("switch", { name: "Disable Zed" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("external_editors_set", {
        editors: [
          expect.objectContaining({ id: "vscode", command: "code --goto {file}:{line}" }),
          expect.objectContaining({ id: "zed", enabled: false }),
        ],
      }),
    );
    expect(command).toHaveValue("code-ins");
  });

  it("shows template placeholder chips and resolvedPath when editing, and persists on Done", async () => {
    stubBackend();
    render(<ExternalEditorsSettings />);

    await openEditorRow("VS Code");

    expect(screen.getByText("{file}")).toBeInTheDocument();
    expect(screen.getByText("{repo}")).toBeInTheDocument();
    expect(screen.getByText("{line}")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Resolved: /Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
      ),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "code-insiders --goto {file}:{line}" },
    });
    expect(
      screen.queryByText(
        "Resolved: /Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
      ),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("external_editors_set", {
        editors: expect.arrayContaining([
          expect.objectContaining({
            id: "vscode",
            command: "code-insiders --goto {file}:{line}",
          }),
        ]),
      }),
    );
  });

  it("discards an unsaved blank custom editor without persisting, and persists a valid one on Done", async () => {
    stubBackend();
    render(<ExternalEditorsSettings />);
    await screen.findByRole("button", { name: "Edit VS Code" });

    // 1. Add and immediately remove a blank row — no confirm dialog, no IPC write.
    fireEvent.click(screen.getByRole("button", { name: "Add custom editor" }));
    expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
    expect(screen.getByText("Name and command are required")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove editor" }));
    expect(useUi.getState().confirm).toBeNull();
    expect(invokeMock).not.toHaveBeenCalledWith("external_editors_set", expect.anything());

    // 2. Add, fill in, and click Done — persists with builtin=false.
    fireEvent.click(screen.getByRole("button", { name: "Add custom editor" }));
    fireEvent.change(screen.getByLabelText("Editor name"), { target: { value: "Neovim" } });
    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "nvim +{line} {file}" },
    });

    const done = screen.getByRole("button", { name: "Done" });
    expect(done).not.toBeDisabled();
    fireEvent.click(done);

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("external_editors_set", {
        editors: expect.arrayContaining([
          expect.objectContaining({
            name: "Neovim",
            command: "nvim +{line} {file}",
            enabled: true,
            builtin: false,
          }),
        ]),
      }),
    );

    // 3. Removing a saved editor prompts confirmation and persists immediately.
    fireEvent.click(screen.getByRole("button", { name: "Remove Neovim" }));
    const confirm = useUi.getState().confirm;
    expect(resolveText(confirm!.title)).toBe("Remove external editor?");
    act(() => confirm!.onConfirm());

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Edit Neovim" })).not.toBeInTheDocument();
    });
    await waitFor(() =>
      expect(invokeMock).toHaveBeenLastCalledWith("external_editors_get"),
    );
  });

  it("runs live Check CLI via probe, displays resolvedPath or missing warning, and ignores stale responses", async () => {
    const slowProbe = deferred<EditorProbeResult>();
    invokeMock.mockImplementation((command: string, args?: Record<string, unknown>) => {
      if (command === "external_editors_get") return Promise.resolve(PRESETS);
      if (command === "external_editor_probe") {
        if (args?.command === "zed-preview {file}") return slowProbe.promise;
        if (args?.command === "missing-ide {file}") {
          return Promise.resolve({ available: false });
        }
        return Promise.resolve({
          available: true,
          resolvedPath: "/opt/homebrew/bin/zed",
        });
      }
      return Promise.resolve();
    });

    render(<ExternalEditorsSettings />);
    await openEditorRow("Zed");

    // 1. Live Check CLI succeeds and renders resolvedPath.
    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "zed-local {file}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check CLI" }));

    await waitFor(() => {
      expect(screen.getByText("Resolved: /opt/homebrew/bin/zed")).toBeInTheDocument();
    });

    // 2. Live Check CLI missing shows Not found + warning.
    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "missing-ide {file}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check CLI" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "“missing-ide” wasn’t found locally — it will stay hidden from file menus until available",
        ),
      ).toBeInTheDocument();
    });

    // 3. Stale probe result is ignored after command changes mid-flight.
    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "zed-preview {file}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check CLI" }));
    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "another-ide {file}" },
    });

    await act(async () => {
      slowProbe.resolve({ available: true, resolvedPath: "/stale/path/zed" });
      await slowProbe.promise;
    });

    expect(screen.queryByText(/\/stale\/path\/zed/)).not.toBeInTheDocument();
  });

  it("surfaces a save failure as an error toast and keeps the row open", async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "external_editors_get") return Promise.resolve(PRESETS);
      if (command === "external_editors_set") return Promise.reject(new Error("permission denied"));
      return Promise.resolve();
    });

    render(<ExternalEditorsSettings />);
    await openEditorRow("VS Code");
    fireEvent.change(screen.getByLabelText("Editor name"), { target: { value: "VS Code Insiders" } });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    await waitFor(() => {
      const lastToast = useNotifications.getState().toasts.slice(-1)[0];
      expect(lastToast?.kind).toBe("error");
      expect(lastToast?.title).toContain("permission denied");
    });
    expect(screen.getByDisplayValue("VS Code Insiders")).toBeInTheDocument();
  });

  it("asks for confirmation on reset and replaces edits with defaults", async () => {
    const defaults = [editor({ id: "vscode", name: "VS Code" })];
    invokeMock.mockImplementation((command: string) => {
      if (command === "external_editors_get") return Promise.resolve(PRESETS);
      if (command === "external_editors_reset") return Promise.resolve(defaults);
      return Promise.resolve();
    });

    render(<ExternalEditorsSettings />);
    await openEditorRow("VS Code");
    fireEvent.change(screen.getByLabelText("Editor name"), { target: { value: "Custom Name" } });

    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    const confirm = useUi.getState().confirm;
    expect(resolveText(confirm!.title)).toBe("Reset external editors to defaults?");

    await act(async () => {
      confirm!.onConfirm();
      await Promise.resolve();
    });

    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("external_editors_reset"));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Edit VS Code" })).toBeInTheDocument();
      expect(screen.queryByDisplayValue("Custom Name")).not.toBeInTheDocument();
    });
  });

  it("reorders rows via pointer drag and persists immediately", async () => {
    stubBackend();
    render(<ExternalEditorsSettings />);
    await screen.findByRole("button", { name: "Drag Zed to reorder" });
    const gripA = screen.getByRole("button", { name: "Drag VS Code to reorder" });

    const cards = [...document.querySelectorAll("[data-editor-card]")] as HTMLElement[];
    const rectAt = (top: number) =>
      ({
        top,
        bottom: top + 56,
        height: 56,
        left: 0,
        right: 0,
        width: 0,
        x: 0,
        y: top,
        toJSON() {},
      }) as DOMRect;
    cards[0].getBoundingClientRect = () => rectAt(0);
    cards[1].getBoundingClientRect = () => rectAt(56);

    fireEvent.pointerDown(gripA, { pointerId: 1, button: 0, isPrimary: true });
    fireEvent.pointerMove(window, { pointerId: 1, clientY: 90 });
    fireEvent.pointerUp(window, { pointerId: 1 });

    const orderNow = screen
      .getAllByRole("button", { name: /^Edit / })
      .map((b) => b.getAttribute("aria-label"));
    expect(orderNow).toEqual(["Edit Zed", "Edit VS Code"]);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("external_editors_set", {
        editors: [
          expect.objectContaining({ id: "zed" }),
          expect.objectContaining({ id: "vscode" }),
        ],
      }),
    );
  });

  it("disables Reset while a reset write is in flight", async () => {
    const slowReset = deferred<ExternalEditor[]>();
    invokeMock.mockImplementation((command: string) => {
      if (command === "external_editors_get") return Promise.resolve(PRESETS);
      if (command === "external_editors_reset") return slowReset.promise;
      return Promise.resolve();
    });

    render(<ExternalEditorsSettings />);
    await screen.findByRole("button", { name: "Reset to defaults" });

    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    const confirm = useUi.getState().confirm!;
    await act(async () => {
      confirm.onConfirm();
      await Promise.resolve();
    });

    expect(screen.getByRole("button", { name: "Reset to defaults" })).toBeDisabled();

    await act(async () => {
      slowReset.resolve(PRESETS);
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Reset to defaults" })).not.toBeDisabled();
    });
  });
});
