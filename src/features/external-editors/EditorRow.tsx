// One external-editor row. Owns only the shared card shell (border, drag lift,
// dimming) and dispatches between `EditorRowView` and `EditorRowEditor`.

import { cn } from "@/lib/cn";
import { DRAG_CARD_CLASS, DRAG_LIFT_STYLE } from "@/features/terminal/agentRowParts";
import type { EditorRowProps } from "./editorRowParts";
import { EditorRowView } from "./EditorRowView";
import { EditorRowEditor } from "./EditorRowEditor";

export type { EditorRowProps };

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
            ? "border-black/[0.14] bg-white shadow-sm dark:border-white/[0.14] dark:bg-neutral-800/80"
            : "border-black/[0.07] bg-black/[0.015] hover:border-black/[0.12] hover:bg-black/[0.03] dark:border-white/[0.08] dark:bg-white/[0.03] dark:hover:border-white/[0.14] dark:hover:bg-white/[0.05]",
        dim && "opacity-70",
      )}
    >
      {editing ? <EditorRowEditor {...props} /> : <EditorRowView {...props} />}
    </div>
  );
}
