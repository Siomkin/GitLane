// Interactive key-chord recorder for Settings → Keyboard Shortcuts.
// Captures the next non-modifier physical keydown in capture phase while
// coordinating Escape ownership with the enclosing Settings modal so Escape
// cancels recording or a pending conflict without closing Settings.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  chordFromKeyboardEvent,
  findShortcutConflict,
  type CustomShortcutKeys,
  type ShortcutConflict,
  type ShortcutId,
  type ShortcutOverrides,
} from "@/lib/shortcuts";
import { useEscapeOwner } from "@/components/chrome/overlays/dialogs/frame";

export interface PendingShortcutConflict {
  targetId: ShortcutId;
  candidate: CustomShortcutKeys;
  conflict: ShortcutConflict;
}

interface UseShortcutRecorderOptions {
  isMac: boolean;
  overrides: ShortcutOverrides;
  onAssign: (id: ShortcutId, keys: CustomShortcutKeys, replaceConflictId?: ShortcutId) => void;
  onReset: (id: ShortcutId) => void;
}

export function useShortcutRecorder({
  isMac,
  overrides,
  onAssign,
  onReset,
}: UseShortcutRecorderOptions) {
  const [recordingId, setRecordingId] = useState<ShortcutId | null>(null);
  const [pendingConflict, setPendingConflict] = useState<PendingShortcutConflict | null>(null);

  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  const onAssignRef = useRef(onAssign);
  onAssignRef.current = onAssign;
  const onResetRef = useRef(onReset);
  onResetRef.current = onReset;

  const cancel = useCallback(() => {
    setRecordingId(null);
    setPendingConflict(null);
  }, []);

  const startRecording = useCallback((id: ShortcutId) => {
    setPendingConflict(null);
    setRecordingId(id);
  }, []);

  const confirmReplace = useCallback(() => {
    setPendingConflict((current) => {
      if (!current || !current.conflict.replaceable) return current;
      onAssignRef.current(current.targetId, current.candidate, current.conflict.shortcut.id);
      setRecordingId(null);
      return null;
    });
  }, []);

  const chooseAnother = useCallback(() => {
    setPendingConflict((current) => {
      if (current) setRecordingId(current.targetId);
      return null;
    });
  }, []);

  // Stay on top of the modal Escape stack while recording or showing a conflict
  // banner so the first Escape cancels here and a second Escape closes Settings.
  useEscapeOwner(cancel, recordingId !== null || pendingConflict !== null);

  useEffect(() => {
    if (!recordingId || pendingConflict !== null) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;

      if (event.key === "Escape" || event.code === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancel();
        return;
      }

      if (
        (event.code === "Backspace" || event.code === "Delete") &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey
      ) {
        event.preventDefault();
        event.stopPropagation();
        onResetRef.current(recordingId);
        cancel();
        return;
      }

      const candidate = chordFromKeyboardEvent(event, isMac);
      if (!candidate) return;

      event.preventDefault();
      event.stopPropagation();

      const conflict = findShortcutConflict(recordingId, candidate, isMac, overridesRef.current);
      if (conflict) {
        setPendingConflict({ targetId: recordingId, candidate, conflict });
        return;
      }

      onAssignRef.current(recordingId, candidate);
      setRecordingId(null);
      setPendingConflict(null);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingId, pendingConflict, isMac, cancel]);

  return {
    recordingId,
    pendingConflict,
    startRecording,
    cancel,
    confirmReplace,
    chooseAnother,
  };
}
