// One external-editor row. Owns only the shared card shell (border, drag
// lift, dimming) and dispatches between `EditorRowView` and `EditorRowEditor`.

import { cn } from "@/lib/cn";
import type { ExternalEditor } from "@/lib/api";
import { DRAG_CARD_CLASS, DRAG_LIFT_STYLE } from "@/features/terminal/agentRowParts";
import type { EditorAvailability } from "./editorDraft";
import { EditorRowView } from "./EditorRowView";
import { EditorRowEditor } from "./EditorRowEditor";

export interface EditorRowProps {
  editor: ExternalEditor;
  editing: boolean;
  availability: EditorAvailability;
  dragging: boolean;
  registerEl: (el: HTMLElement | null) => void;
  onHandleDown: (e: React.PointerEvent) => void;
  onEdit: () => void;
  onDone: () => void;
  onToggleEnabled: () => void;
  onNameChange: (value: string) => void;
  onCommandChange: (value: string) => void;
  onCheck: () => void;
  onDelete: () => void;
}

export function EditorRow(props: EditorRowProps) {
  const { editor, editing, dragging, registerEl } = props;
  const dim = !editing && !editor.enabled;

  return (
    <div
      ref={registerEl}
      data-editor-card
      style={dragging ? DRAG_LIFT_STYLE : undefined}
      className={cn(
        "rounded-xl border transition-colors",
        dragging
          ? DRAG_CARD_CLASS
          : editing
            ? "border-black/[0.1] bg-white shadow-sm dark:border-white/[0.12] dark:bg-neutral-800/70"
            : "border-black/[0.05] hover:border-black/[0.11] hover:bg-white dark:border-white/[0.06] dark:hover:border-white/[0.12] dark:hover:bg-neutral-800/40",
        dim && "opacity-55",
      )}
    >
      {editing ? <EditorRowEditor {...props} /> : <EditorRowView {...props} />}
    </div>
  );
}
