// Pure external-editor draft transforms — no React, no IPC. The Settings
// panel keeps the user's in-progress edits in a local `draft` list and commits
// it to the backend on Save; every transform here is a list-in / list-out
// function so CRUD + reorder + availability resolution stay testable outside
// the render tree.

import type { ExternalEditor } from "@/lib/api";

/** Per-row live availability-check state for the manual "Check" button. */
export type CheckStatus = "checking" | "found" | "missing";

export interface EditorCheck {
  command: string;
  status: CheckStatus;
  resolvedPath?: string;
}

export type AvailabilityStatus = CheckStatus | "unchecked";

export interface EditorAvailability {
  status: AvailabilityStatus;
  resolvedPath?: string;
  /** True when the result came from the user's live Check rather than initial load. */
  fromCheck: boolean;
}

/** Compact signature of the persisted fields (`id`, `name`, `command`,
 *  `enabled`, `builtin`) — ignores `available` and `resolvedPath`, which the
 *  backend recomputes on read. Used for dirty detection so an availability
 *  refresh never reads as a pending edit. */
export function editorSignature(list: readonly ExternalEditor[]): string {
  return JSON.stringify(
    list.map(({ id, name, command, enabled, builtin }) => ({
      id,
      name,
      command,
      enabled,
      builtin,
    })),
  );
}

/** First token of a command template (respecting a quoted executable path). */
export function bin(command: string): string {
  const trimmed = command.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
    const quote = trimmed[0];
    const end = trimmed.indexOf(quote, 1);
    if (end > 1) return trimmed.slice(1, end);
  }
  return trimmed.split(/\s+/)[0] ?? "";
}

/** An external editor is valid once it has both a non-blank name and command. */
export function isEditorValid(editor: { name: string; command: string }): boolean {
  return editor.name.trim() !== "" && editor.command.trim() !== "";
}

/** Save stays disabled until every drafted editor is valid. */
export function areEditorsValid(list: readonly ExternalEditor[]): boolean {
  return list.every(isEditorValid);
}

/** Has the draft diverged from the last-saved list (ignoring availability)? */
export function isDraftDirty(
  draft: readonly ExternalEditor[],
  saved: readonly ExternalEditor[],
): boolean {
  return editorSignature(draft) !== editorSignature(saved);
}

/** A fresh, user-added custom editor row (`builtin: false`, enabled). */
export function blankEditor(): ExternalEditor {
  return {
    id: crypto.randomUUID(),
    name: "",
    command: "",
    enabled: true,
    builtin: false,
    available: false,
  };
}

/** Patch one editor's fields by id (preserving `builtin` unless explicitly patched). */
export function updateEditor(
  list: readonly ExternalEditor[],
  id: string,
  patch: Partial<ExternalEditor>,
): ExternalEditor[] {
  return list.map((editor) => (editor.id === id ? { ...editor, ...patch } : editor));
}

/** Drop an editor by id. */
export function removeEditor(list: readonly ExternalEditor[], id: string): ExternalEditor[] {
  return list.filter((editor) => editor.id !== id);
}

/** Move one entry of a draft list; out-of-range or no-op moves return `list`. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Build the list safe to persist immediately: omits newly-added rows that have
 *  not yet been committed via Done (except `commitId`), and falls back to the
 *  last-saved copy of any other row still being edited, so toggling or moving
 *  one row cannot commit a half-typed name in another. `enabled` is kept: the
 *  switch writes immediately. */
export function buildPersistableEditors(
  draft: readonly ExternalEditor[],
  saved: readonly ExternalEditor[],
  unsavedIds: ReadonlySet<string>,
  editingIds: ReadonlySet<string>,
  commitId?: string,
): ExternalEditor[] {
  const savedById = new Map(saved.map((editor) => [editor.id, editor]));
  const result: ExternalEditor[] = [];
  for (const editor of draft) {
    if (editor.id === commitId) {
      result.push(editor);
      continue;
    }
    if (unsavedIds.has(editor.id)) continue;
    if (editingIds.has(editor.id)) {
      const prior = savedById.get(editor.id);
      if (prior) result.push({ ...prior, enabled: editor.enabled });
      continue;
    }
    result.push(editor);
  }
  return result;
}

/** Resolve availability to display for a draft row: live Check results take
 *  precedence when their command still matches; otherwise an unchanged saved
 *  command reuses the backend-probed `available` and `resolvedPath`. Edited or
 *  new commands stay `"unchecked"` until probed or saved. */
export function resolveEditorAvailability(
  editor: ExternalEditor,
  saved: ExternalEditor | undefined,
  check: EditorCheck | undefined,
): EditorAvailability {
  if (check?.command === editor.command) {
    return {
      status: check.status,
      resolvedPath: check.resolvedPath,
      fromCheck: true,
    };
  }
  if (saved && saved.command === editor.command) {
    return {
      status: saved.available ? "found" : "missing",
      resolvedPath: saved.resolvedPath,
      fromCheck: false,
    };
  }
  return { status: "unchecked", fromCheck: false };
}
