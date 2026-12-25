import { describe, expect, it } from "vitest";
import type { ExternalEditor } from "@/lib/api";
import {
  bin,
  buildPersistableEditors,
  editorSignature,
  isDraftDirty,
  resolveEditorAvailability,
  updateEditor,
} from "./editorDraft";

const editor = (over: Partial<ExternalEditor> & Pick<ExternalEditor, "id">): ExternalEditor => ({
  name: over.id,
  command: `${over.id} {file}`,
  enabled: true,
  builtin: true,
  available: true,
  ...over,
});

const list = (...ids: string[]) => ids.map((id) => editor({ id }));

describe("bin", () => {
  it("extracts bare executables, quoted paths with spaces, and handles blanks", () => {
    expect(bin("  code --goto {file}:{line} ")).toBe("code");
    expect(bin('"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" {file}')).toBe(
      "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
    );
    expect(bin("'/usr/local/bin/my editor' {file}")).toBe("/usr/local/bin/my editor");
    expect(bin("   ")).toBe("");
  });
});

describe("editorSignature / isDraftDirty", () => {
  it("ignores computed availability and resolvedPath fields", () => {
    const a = [editor({ id: "vscode", available: true, resolvedPath: "/usr/local/bin/code" })];
    const b = [editor({ id: "vscode", available: false, resolvedPath: undefined })];
    expect(editorSignature(a)).toBe(editorSignature(b));
    expect(isDraftDirty(a, b)).toBe(false);
  });

  it("reports dirty when persisted fields change", () => {
    const saved = list("vscode");
    expect(isDraftDirty(updateEditor(saved, "vscode", { enabled: false }), saved)).toBe(true);
    expect(isDraftDirty(updateEditor(saved, "vscode", { command: "code {file}" }), saved)).toBe(
      true,
    );
    expect(isDraftDirty(updateEditor(saved, "vscode", { builtin: false }), saved)).toBe(true);
    expect(isDraftDirty(saved, saved)).toBe(false);
  });
});

describe("resolveEditorAvailability", () => {
  it("prefers a matching live check result over saved availability", () => {
    const saved = editor({ id: "zed", command: "zed {file}", available: false });
    const check = {
      command: "zed {file}",
      status: "found" as const,
      resolvedPath: "/Applications/Zed.app/Contents/MacOS/cli",
    };
    expect(resolveEditorAvailability(saved, saved, check)).toEqual({
      status: "found",
      resolvedPath: "/Applications/Zed.app/Contents/MacOS/cli",
      fromCheck: true,
    });
  });

  it("falls back to saved availability and resolvedPath when command is unchanged", () => {
    const saved = editor({
      id: "vscode",
      command: "code --goto {file}:{line}",
      available: true,
      resolvedPath: "/usr/local/bin/code",
    });
    expect(resolveEditorAvailability(saved, saved, undefined)).toEqual({
      status: "found",
      resolvedPath: "/usr/local/bin/code",
      fromCheck: false,
    });

    const missingSaved = { ...saved, available: false, resolvedPath: undefined };
    expect(resolveEditorAvailability(missingSaved, missingSaved, undefined)).toEqual({
      status: "missing",
      resolvedPath: undefined,
      fromCheck: false,
    });
  });

  it("drops stale saved availability when the command changes", () => {
    const saved = editor({
      id: "vscode",
      command: "code --goto {file}:{line}",
      available: true,
      resolvedPath: "/usr/local/bin/code",
    });
    const edited = { ...saved, command: "code-insiders {file}" };
    expect(resolveEditorAvailability(edited, saved, undefined)).toEqual({
      status: "unchecked",
      fromCheck: false,
    });
  });
});

describe("buildPersistableEditors", () => {
  it("omits uncommitted unsaved rows unless explicitly committed, and protects invalid peer edits", () => {
    const saved = [editor({ id: "vscode" }), editor({ id: "zed" })];
    const draft = [
      editor({ id: "vscode", command: "" }), // invalid peer edit
      editor({ id: "zed", enabled: false }),
      editor({ id: "new-blank", name: "", command: "", builtin: false }),
      editor({ id: "new-ready", name: "Neovim", command: "nvim {file}", builtin: false }),
    ];
    const unsaved = new Set(["new-blank", "new-ready"]);
    const editing = new Set(["vscode", "new-blank", "new-ready"]);

    const withoutCommit = buildPersistableEditors(draft, saved, unsaved, editing);
    expect(withoutCommit.map((e) => [e.id, e.command, e.enabled])).toEqual([
      ["vscode", "vscode {file}", true],
      ["zed", "zed {file}", false],
    ]);

    const committingNew = buildPersistableEditors(draft, saved, unsaved, editing, "new-ready");
    expect(committingNew.map((e) => e.id)).toEqual(["vscode", "zed", "new-ready"]);
  });

  it("keeps a valid in-progress edit off disk while another row is written", () => {
    const saved = [editor({ id: "vscode", name: "VS Code" }), editor({ id: "zed" })];
    const draft = [
      editor({ id: "vscode", name: "VS C", enabled: false }),
      editor({ id: "zed", enabled: false }),
    ];
    const editing = new Set(["vscode"]);

    expect(
      buildPersistableEditors(draft, saved, new Set(), editing).map((e) => [e.name, e.enabled]),
    ).toEqual([
      ["VS Code", false],
      ["zed", false],
    ]);
    expect(buildPersistableEditors(draft, saved, new Set(), editing, "vscode")[0].name).toBe("VS C");
  });
});
