// Focused editor hook for the External Editors settings panel. Owns the local
// `draft` (in-progress edits), per-row live availability "Check" state, inline
// expanded row tracking, and load/save/reset orchestration against
// `useExternalEditors`. All draft transforms live in `editorDraft.ts`.

import { useEffect, useRef, useState } from "react";
import { useDraftState } from "@/hooks/useDraftState";
import { localized } from "@/lib/i18n";
import { useUi } from "@/store/ui";
import { useExternalEditors } from "@/store/externalEditors";
import type { ExternalEditor } from "@/lib/api";
import {
  type EditorAvailability,
  type EditorCheck,
  areEditorsValid,
  blankEditor,
  editorSignature,
  isDraftDirty,
  moveItem,
  removeEditor,
  resolveEditorAvailability,
  updateEditor,
} from "./editorDraft";

export interface ExternalEditorDraft {
  saved: ExternalEditor[];
  loading: boolean;
  error: string | null;
  draft: ExternalEditor[];
  saving: boolean;
  dirty: boolean;
  valid: boolean;
  availabilityOf: (editor: ExternalEditor) => EditorAvailability;
  isEditing: (id: string) => boolean;
  startEdit: (id: string) => void;
  stopEdit: (id: string) => void;
  add: () => void;
  update: (id: string, patch: Partial<ExternalEditor>) => void;
  editCommand: (id: string, command: string) => void;
  checkEditor: (id: string) => Promise<void>;
  move: (from: number, to: number) => void;
  confirmDelete: (editor: ExternalEditor) => void;
  save: () => Promise<void>;
  reset: () => void;
}

export function useExternalEditorDraft(): ExternalEditorDraft {
  const saved = useExternalEditors((s) => s.editors);
  const loading = useExternalEditors((s) => s.loading);
  const error = useExternalEditors((s) => s.error);
  const load = useExternalEditors((s) => s.load);
  const saveEditors = useExternalEditors((s) => s.save);
  const resetEditors = useExternalEditors((s) => s.reset);
  const probe = useExternalEditors((s) => s.probe);
  const showToast = useUi((s) => s.showToast);
  const requestConfirm = useUi((s) => s.requestConfirm);

  const { draft, apply, adopt } = useDraftState(saved, editorSignature);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const busy = saving || resetting;

  useEffect(() => {
    void load();
  }, [load]);

  // Per-row live Check state; the generation counter discards stale responses
  // if the user edits or deletes the command while a probe is in flight.
  const [checks, setChecks] = useState<Record<string, EditorCheck>>({});
  const checkGeneration = useRef<Record<string, number>>({});
  const savedById = new Map(saved.map((editor) => [editor.id, editor]));

  const availabilityOf = (editor: ExternalEditor): EditorAvailability =>
    resolveEditorAvailability(editor, savedById.get(editor.id), checks[editor.id]);

  const setCheck = (id: string, check: EditorCheck) =>
    setChecks((current) => ({ ...current, [id]: check }));

  const clearCheck = (id: string) => {
    checkGeneration.current[id] = (checkGeneration.current[id] ?? 0) + 1;
    setChecks((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const clearAllChecks = () => {
    for (const id of Object.keys(checkGeneration.current)) {
      checkGeneration.current[id] += 1;
    }
    setChecks({});
  };

  const [editingIds, setEditingIds] = useState<Set<string>>(() => new Set());
  const isEditing = (id: string) => editingIds.has(id);
  const startEdit = (id: string) =>
    setEditingIds((current) => (current.has(id) ? current : new Set(current).add(id)));
  const stopEdit = (id: string) =>
    setEditingIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });

  const dirty = isDraftDirty(draft, saved);
  const valid = areEditorsValid(draft);

  const add = () => {
    const row = blankEditor();
    apply((current) => [...current, row]);
    startEdit(row.id);
  };

  const update = (id: string, patch: Partial<ExternalEditor>) =>
    apply((current) => updateEditor(current, id, patch));

  const editCommand = (id: string, command: string) => {
    apply((current) => updateEditor(current, id, { command }));
    clearCheck(id);
  };

  const move = (from: number, to: number) => apply((current) => moveItem(current, from, to));

  const checkEditor = async (id: string) => {
    const editor = draft.find((item) => item.id === id);
    if (!editor || !editor.command.trim()) {
      clearCheck(id);
      return;
    }
    const command = editor.command;
    const generation = (checkGeneration.current[id] ?? 0) + 1;
    checkGeneration.current[id] = generation;
    setCheck(id, { command, status: "checking" });
    try {
      const result = await probe(command);
      if (checkGeneration.current[id] !== generation) return;
      setCheck(id, {
        command,
        status: result.available ? "found" : "missing",
        resolvedPath: result.resolvedPath,
      });
    } catch {
      if (checkGeneration.current[id] !== generation) return;
      setCheck(id, { command, status: "missing" });
    }
  };

  const confirmDelete = (editor: ExternalEditor) => {
    requestConfirm({
      title: localized("settings:externalEditors.confirmDeleteTitle"),
      message: localized("settings:externalEditors.confirmDeleteMessage", {
        name: editor.name.trim() || localized("settings:externalEditors.untitled"),
      }),
      confirmLabel: localized("settings:externalEditors.confirmDeleteButton"),
      danger: true,
      onConfirm: () => {
        apply((current) => removeEditor(current, editor.id));
        clearCheck(editor.id);
        stopEdit(editor.id);
      },
    });
  };

  const save = async () => {
    if (busy) return;
    setSaving(true);
    try {
      await saveEditors(draft);
      clearAllChecks();
    } catch (e) {
      showToast(e, "error");
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    if (busy) return;
    requestConfirm({
      title: localized("settings:externalEditors.confirmResetTitle"),
      message: localized("settings:externalEditors.confirmResetMessage"),
      confirmLabel: localized("settings:externalEditors.confirmResetButton"),
      danger: true,
      onConfirm: async () => {
        if (busy) return;
        setResetting(true);
        try {
          await resetEditors();
          adopt(useExternalEditors.getState().editors);
          clearAllChecks();
          setEditingIds(new Set());
        } catch (e) {
          showToast(e, "error");
        } finally {
          setResetting(false);
        }
      },
    });
  };

  return {
    saved,
    loading,
    error,
    draft,
    saving: busy,
    dirty,
    valid,
    availabilityOf,
    isEditing,
    startEdit,
    stopEdit,
    add,
    update,
    editCommand,
    checkEditor,
    move,
    confirmDelete,
    save,
    reset,
  };
}
