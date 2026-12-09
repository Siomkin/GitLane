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
  it("renders built-in presets with detected and missing availability badges", async () => {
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
    expect(screen.getByRole("button", { name: "Save editors" })).toBeDisabled();
  });

  it("toggles enabled state and marks the draft dirty", async () => {
    stubBackend();
    render(<ExternalEditorsSettings />);

    const toggle = await screen.findByRole("switch", { name: "Disable VS Code" });
    fireEvent.click(toggle);

    expect(screen.getByRole("switch", { name: "Enable VS Code" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByRole("button", { name: "Save editors" })).not.toBeDisabled();
  });

  it("shows template placeholder hints and resolvedPath when editing a row", async () => {
    stubBackend();
    render(<ExternalEditorsSettings />);

    await openEditorRow("VS Code");

    expect(screen.getByText("{file}")).toBeInTheDocument();
    expect(screen.getByText("{repo}")).toBeInTheDocument();
    expect(screen.getByText("{line}")).toBeInTheDocument();
    expect(
      screen.getByText("/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "code-insiders --goto {file}:{line}" },
    });
    expect(
      screen.queryByText("/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save editors" })).not.toBeDisabled();
  });

  it("adds a custom editor with builtin=false, saves it, and allows removing it", async () => {
    stubBackend();
    render(<ExternalEditorsSettings />);
    await screen.findByRole("button", { name: "Edit VS Code" });

    fireEvent.click(screen.getByRole("button", { name: "Add custom editor" }));
    expect(screen.getByRole("button", { name: "Save editors" })).toBeDisabled();
    expect(screen.getByText("Name and command are required")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Editor name"), { target: { value: "Neovim" } });
    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "nvim +{line} {file}" },
    });

    const save = screen.getByRole("button", { name: "Save editors" });
    expect(save).not.toBeDisabled();
    fireEvent.click(save);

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

    fireEvent.click(screen.getByRole("button", { name: "Remove Neovim" }));
    const confirm = useUi.getState().confirm;
    expect(resolveText(confirm!.title)).toBe("Remove external editor?");
    act(() => confirm!.onConfirm());

    expect(screen.queryByDisplayValue("Neovim")).not.toBeInTheDocument();
  });

  it("runs live Check via probe, displays resolvedPath or missing warning, and ignores stale responses", async () => {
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

    // 1. Live Check succeeds and renders resolvedPath.
    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "zed-local {file}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));

    await waitFor(() => {
      expect(screen.getByText("/opt/homebrew/bin/zed")).toBeInTheDocument();
    });

    // 2. Live Check missing shows Not found + warning.
    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "missing-ide {file}" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));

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
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    fireEvent.change(screen.getByLabelText("Editor command template"), {
      target: { value: "another-ide {file}" },
    });

    await act(async () => {
      slowProbe.resolve({ available: true, resolvedPath: "/stale/path/zed" });
      await slowProbe.promise;
    });

    expect(screen.queryByText("/stale/path/zed")).not.toBeInTheDocument();
  });

  it("surfaces a save failure as an error toast", async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "external_editors_get") return Promise.resolve(PRESETS);
      if (command === "external_editors_set") return Promise.reject(new Error("permission denied"));
      return Promise.resolve();
    });

    render(<ExternalEditorsSettings />);
    await openEditorRow("VS Code");
    fireEvent.change(screen.getByLabelText("Editor name"), { target: { value: "VS Code Insiders" } });
    fireEvent.click(screen.getByRole("button", { name: "Save editors" }));

    await waitFor(() => {
      const lastToast = useNotifications.getState().toasts.slice(-1)[0];
      expect(lastToast?.kind).toBe("error");
      expect(lastToast?.title).toContain("permission denied");
    });
  });

  it("asks for confirmation on reset and replaces dirty edits with defaults", async () => {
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

  it("reorders rows via pointer drag and enables Save", async () => {
    stubBackend();
    render(<ExternalEditorsSettings />);
    await screen.findByRole("button", { name: "Drag Zed to reorder" });
    const gripA = screen.getByRole("button", { name: "Drag VS Code to reorder" });

    const cards = [...document.querySelectorAll("[data-editor-card]")] as HTMLElement[];
    const rectAt = (top: number) =>
      ({
        top,
        bottom: top + 46,
        height: 46,
        left: 0,
        right: 0,
        width: 0,
        x: 0,
        y: top,
        toJSON() {},
      }) as DOMRect;
    cards[0].getBoundingClientRect = () => rectAt(0);
    cards[1].getBoundingClientRect = () => rectAt(46);

    fireEvent.pointerDown(gripA, { pointerId: 1, button: 0, isPrimary: true });
    fireEvent.pointerMove(window, { pointerId: 1, clientY: 80 });
    fireEvent.pointerUp(window, { pointerId: 1 });

    const orderNow = screen
      .getAllByRole("button", { name: /^Edit / })
      .map((b) => b.getAttribute("aria-label"));
    expect(orderNow).toEqual(["Edit Zed", "Edit VS Code"]);
    expect(screen.getByRole("button", { name: "Save editors" })).not.toBeDisabled();
  });

  it("disables both Save and Reset while a reset write is in flight", async () => {
    const slowReset = deferred<ExternalEditor[]>();
    invokeMock.mockImplementation((command: string) => {
      if (command === "external_editors_get") return Promise.resolve(PRESETS);
      if (command === "external_editors_reset") return slowReset.promise;
      return Promise.resolve();
    });

    render(<ExternalEditorsSettings />);
    const toggle = await screen.findByRole("switch", { name: "Disable VS Code" });
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Save editors" })).not.toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    const confirm = useUi.getState().confirm!;
    await act(async () => {
      confirm.onConfirm();
      await Promise.resolve();
    });

    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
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
