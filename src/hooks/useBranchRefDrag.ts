import type { PointerEvent as ReactPointerEvent } from "react";
import { BranchKind } from "@/lib/api";
import type { BranchRefKind } from "@/lib/graphActions";
import { refDropTargetAttrs } from "@/lib/branchDragTargets";
import { useUi } from "@/store/ui";
import { beginBranchPointerDrag } from "./branchPointerDrag";

export type BranchRefDragOptions =
  | {
      draggable: false;
      stopPropagation?: boolean;
    }
  | {
      draggable: true;
      kind: BranchRefKind;
      /** Only local branches are writable graph targets. */
      droppable: boolean;
      stopPropagation?: boolean;
    };

/** Drag wiring shared by every draggable branch-ref affordance — the graph's
 * `RefPill` and the branch navigator's rows. The ref is both a drag
 * source (start a branch op) and a drop target (drop another ref onto it →
 * action menu). Reads/writes the `ui` store exactly as the call sites did.
 *
 * The gesture is pointer-driven, not HTML5 drag-and-drop: with Tauri's native
 * file drag enabled (folder drops onto the window, issue #717), HTML5 dnd is
 * unavailable inside the webview on Windows/Linux. `dndProps` therefore arms
 * the pointer controller (`beginBranchPointerDrag`) and declares this element
 * a drop target via data attributes; see `lib/branchDragTargets`.
 *
 * Returns the `isDropTarget` flag (for the drop highlight) plus `dndProps` to
 * spread onto the row element. */
export function useBranchRefDrag(
  refName: string,
  options: BranchRefDragOptions,
) {
  const stopPropagation = options.stopPropagation ?? false;
  // The only subscribed slice: `draggingFrom` drives the drop-target highlight
  // (and thus the re-render while a drag is live). The controller reads the
  // store at event time, so passive targets never re-render on a drag start
  // (the old event-time `useUi.getState()` reads, preserved).
  const draggingFrom = useUi((s) => s.draggingFrom);

  const droppable = options.draggable ? options.droppable : false;
  const isSameRef =
    options.draggable &&
    draggingFrom?.name === refName &&
    draggingFrom.kind === options.kind;
  // Remote-tracking refs are read-only targets: only a dragged local branch can
  // move onto one. Use the same predicate for highlight, drag-over, and drop so
  // the UI never advertises an inert target.
  const canDropHere =
    droppable &&
    draggingFrom != null &&
    !isSameRef &&
    (options.draggable && (options.kind === BranchKind.Local || draggingFrom.kind === BranchKind.Local));
  const isDropTarget = canDropHere;

  if (!options.draggable) return { isDropTarget, dndProps: { draggable: false as const } };

  const dndProps = {
    // HTML5 dragging stays off — the pointer gesture owns the interaction
    // (native file drag disables HTML5 dnd inside the webview anyway).
    draggable: false as const,
    ...(droppable ? refDropTargetAttrs(refName, options.kind) : {}),
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      beginBranchPointerDrag({
        source: { name: refName, kind: options.kind },
        event: e,
        stopPropagation,
      });
    },
  };

  return { isDropTarget, dndProps };
}
