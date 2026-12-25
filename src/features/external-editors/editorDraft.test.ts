import { describe, expect, it } from "vitest";
import type { ExternalEditor } from "@/lib/api";
import {
  areEditorsValid,
  bin,
  blankEditor,
  buildPersistableEditors,
  editorSignature,
  isDraftDirty,
  isEditorValid,
  moveItem,
  removeEditor,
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

describe("isEditorValid / areEditorsValid", () => {
  it("requires a non-blank name and command", () => {
    expect(isEditorValid(editor({ id: "vscode" }))).toBe(true);
    expect(isEditorValid(editor({ id: "vscode", name: "  " }))).toBe(false);
    expect(isEditorValid(editor({ id: "vscode", command: "" }))).toBe(false);
  });

  it("areEditorsValid is true only when every entry is valid", () => {
    expect(areEditorsValid(list("vscode", "zed"))).toBe(true);
    expect(areEditorsValid([editor({ id: "vscode" }), editor({ id: "zed", command: "  " })])).toBe(
      false,
    );
    expect(areEditorsValid([])).toBe(true);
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

describe("blankEditor", () => {
  it("creates an enabled non-builtin blank editor with unique id", () => {
    const first = blankEditor();
    const second = blankEditor();
    expect(first).toMatchObject({
      name: "",
      command: "",
      enabled: true,
      builtin: false,
      available: false,
    });
    expect(first.id).not.toBe(second.id);
  });
});

describe("updateEditor / removeEditor / moveItem", () => {
  it("patches only the matching editor and preserves builtin", () => {
    const after = updateEditor(list("vscode", "zed"), "zed", { name: "Zed Nightly" });
    expect(after[0]).toMatchObject({ id: "vscode", name: "vscode", builtin: true });
    expect(after[1]).toMatchObject({ id: "zed", name: "Zed Nightly", builtin: true });
  });

  it("returns unchanged items when id is missing", () => {
    const before = list("vscode");
    expect(updateEditor(before, "missing", { name: "Other" })).toEqual(before);
  });

  it("removes the matching editor", () => {
    expect(removeEditor(list("vscode", "zed"), "vscode").map((e) => e.id)).toEqual(["zed"]);
  });

  it("reorders within range and ignores out-of-range moves", () => {
    expect(moveItem(list("a", "b", "c"), 0, 2).map((e) => e.id)).toEqual(["b", "c", "a"]);
    const before = list("a", "b");
    expect(moveItem(before, 1, 1)).toBe(before);
    expect(moveItem(before, 0, 5)).toBe(before);
    expect(moveItem(before, -1, 0)).toBe(before);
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
