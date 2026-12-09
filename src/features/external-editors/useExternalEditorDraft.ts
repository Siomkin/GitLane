// Focused editor hook for the External Editors settings panel. Owns the local
// `draft` (for in-progress inline edits and newly-added rows), per-row live
// availability "Check CLI" state, and instant persistence against
// `useExternalEditors` (whose `save` serializes writes via `writeQueue`).

import { useEffect, useRef, useState } from "react";
import { useDraftState } from "@/hooks/useDraftState";
import { localized } from "@/lib/i18n";
import { useUi } from "@/store/ui";
import { useExternalEditors } from "@/store/externalEditors";
import type { ExternalEditor } from "@/lib/api";
import {
  type EditorAvailability,
  type EditorCheck,
  blankEditor,
  buildPersistableEditors,
  editorSignature,
  isEditorValid,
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
  lastUsedEditorId: string | null;
  availabilityOf: (editor: ExternalEditor) => EditorAvailability;
  isEditing: (id: string) => boolean;
  startEdit: (id: string) => void;
  commitEdit: (id: string) => Promise<void>;
  add: () => void;
  toggleEnabled: (id: string) => void;
  updateName: (id: string, name: string) => void;
  editCommand: (id: string, command: string) => void;
  checkEditor: (id: string) => Promise<void>;
  move: (from: number, to: number) => void;
  confirmDelete: (editor: ExternalEditor) => void;
  reset: () => void;
}

export function useExternalEditorDraft(): ExternalEditorDraft {
  const saved = useExternalEditors((s) => s.editors);
  const loading = useExternalEditors((s) => s.loading);
  const error = useExternalEditors((s) => s.error);
  const lastUsedEditorId = useExternalEditors((s) => s.lastUsedEditorId);
  const load = useExternalEditors((s) => s.load);
  const saveEditors = useExternalEditors((s) => s.save);
  const resetEditors = useExternalEditors((s) => s.reset);
  const probe = useExternalEditors((s) => s.probe);
  const showToast = useUi((s) => s.showToast);
  const requestConfirm = useUi((s) => s.requestConfirm);

  const { draft, draftRef, apply, adopt } = useDraftState(saved, editorSignature);
  const savedRef = useRef(saved);
  savedRef.current = saved;

  const [pendingWrites, setPendingWrites] = useState(0);
  const [resetting, setResetting] = useState(false);
  const saving = pendingWrites > 0 || resetting;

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
  const editingIdsRef = useRef(editingIds);
  editingIdsRef.current = editingIds;

  // Newly-added custom editors stay local until committed via Done; deleting
  // one before commit discards it without touching disk.
  const [unsavedIds, setUnsavedIds] = useState<Set<string>>(() => new Set());
  const unsavedIdsRef = useRef(unsavedIds);
  unsavedIdsRef.current = unsavedIds;

  const isEditing = (id: string) => editingIds.has(id);

  const startEdit = (id: string) => {
    setEditingIds((current) => {
      if (current.has(id)) return current;
      const next = new Set(current).add(id);
      editingIdsRef.current = next;
      return next;
    });
  };

  const stopEdit = (id: string) => {
    setEditingIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      editingIdsRef.current = next;
      return next;
    });
  };

  const dropUnsaved = (id: string) => {
    setUnsavedIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      unsavedIdsRef.current = next;
      return next;
    });
  };

  const persist = async (payload: ExternalEditor[]): Promise<boolean> => {
    setPendingWrites((n) => n + 1);
    try {
      await saveEditors(payload);
      if (editingIdsRef.current.size === 0 && unsavedIdsRef.current.size === 0) {
        adopt(useExternalEditors.getState().editors);
      }
      return true;
    } catch (e) {
      showToast(e, "error");
      return false;
    } finally {
      setPendingWrites((n) => Math.max(0, n - 1));
    }
  };

  const add = () => {
    const row = blankEditor();
    apply((current) => [...current, row]);
    setUnsavedIds((current) => {
      const next = new Set(current).add(row.id);
      unsavedIdsRef.current = next;
      return next;
    });
    startEdit(row.id);
  };

  const toggleEnabled = (id: string) => {
    const prev = draftRef.current;
    const target = prev.find((item) => item.id === id);
    if (!target) return;
    const next = apply((current) => updateEditor(current, id, { enabled: !target.enabled }));
    if (unsavedIdsRef.current.has(id)) return;
    const payload = buildPersistableEditors(
      next,
      savedRef.current,
      unsavedIdsRef.current,
      editingIdsRef.current,
    );
    void persist(payload).then((ok) => {
      if (!ok) apply((current) => updateEditor(current, id, { enabled: target.enabled }));
    });
  };

  const updateName = (id: string, name: string) => {
    apply((current) => updateEditor(current, id, { name }));
  };

  const editCommand = (id: string, command: string) => {
    apply((current) => updateEditor(current, id, { command }));
    clearCheck(id);
  };

  const move = (from: number, to: number) => {
    const prev = draftRef.current;
    const next = apply((current) => moveItem(current, from, to));
    if (next === prev) return;
    const payload = buildPersistableEditors(
      next,
      savedRef.current,
      unsavedIdsRef.current,
      editingIdsRef.current,
    );
    if (editorSignature(payload) === editorSignature(savedRef.current)) return;
    void persist(payload).then((ok) => {
      if (!ok) adopt(useExternalEditors.getState().editors);
    });
  };

  const commitEdit = async (id: string) => {
    const item = draftRef.current.find((editor) => editor.id === id);
    if (!item) {
      stopEdit(id);
      dropUnsaved(id);
      return;
    }
    if (!isEditorValid(item)) return;

    const payload = buildPersistableEditors(
      draftRef.current,
      savedRef.current,
      unsavedIdsRef.current,
      editingIdsRef.current,
      id,
    );
    if (editorSignature(payload) === editorSignature(savedRef.current)) {
      stopEdit(id);
      dropUnsaved(id);
      return;
    }

    const ok = await persist(payload);
    if (ok) {
      stopEdit(id);
      dropUnsaved(id);
      clearCheck(id);
      if (editingIdsRef.current.size === 0 && unsavedIdsRef.current.size === 0) {
        adopt(useExternalEditors.getState().editors);
      }
    }
  };

  const checkEditor = async (id: string) => {
    const editor = draftRef.current.find((item) => item.id === id);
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
    if (unsavedIdsRef.current.has(editor.id)) {
      apply((current) => removeEditor(current, editor.id));
      clearCheck(editor.id);
      stopEdit(editor.id);
      dropUnsaved(editor.id);
      return;
    }
    requestConfirm({
      title: localized("settings:externalEditors.confirmDeleteTitle"),
      message: localized("settings:externalEditors.confirmDeleteMessage", {
        name: editor.name.trim() || localized("settings:externalEditors.untitled"),
      }),
      confirmLabel: localized("settings:externalEditors.confirmDeleteButton"),
      danger: true,
      onConfirm: () => {
        const next = apply((current) => removeEditor(current, editor.id));
        clearCheck(editor.id);
        stopEdit(editor.id);
        const payload = buildPersistableEditors(
          next,
          savedRef.current,
          unsavedIdsRef.current,
          editingIdsRef.current,
        );
        void persist(payload).then((ok) => {
          if (!ok) adopt(useExternalEditors.getState().editors);
        });
      },
    });
  };

  const reset = () => {
    if (saving) return;
    requestConfirm({
      title: localized("settings:externalEditors.confirmResetTitle"),
      message: localized("settings:externalEditors.confirmResetMessage"),
      confirmLabel: localized("settings:externalEditors.confirmResetButton"),
      danger: true,
      onConfirm: async () => {
        if (resetting) return;
        setResetting(true);
        try {
          await resetEditors();
          adopt(useExternalEditors.getState().editors);
          clearAllChecks();
          editingIdsRef.current = new Set();
          unsavedIdsRef.current = new Set();
          setEditingIds(new Set());
          setUnsavedIds(new Set());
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
    saving,
    lastUsedEditorId,
    availabilityOf,
    isEditing,
    startEdit,
    commitEdit,
    add,
    toggleEnabled,
    updateName,
    editCommand,
    checkEditor,
    move,
    confirmDelete,
    reset,
  };
}
