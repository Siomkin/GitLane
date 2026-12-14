import type { PointerEvent as ReactPointerEvent } from "react";
import type { BranchRefKind } from "@/lib/graphActions";
import { refDropTargetAttrs } from "@/lib/branchDragTargets";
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
 * `RefPill` / `CombinedRefPill` and the branch navigator's rows. The ref is
 * both a drag source (start a branch op) and a passive drop target (drop
 * another ref onto it → action menu).
 *
 * The gesture is pointer-driven, not HTML5 drag-and-drop: with Tauri's native
 * file drag enabled (folder drops onto the window, issue #717), HTML5 dnd is
 * unavailable inside the webview on Windows/Linux. `dndProps` arms the pointer
 * controller (`beginBranchPointerDrag`) and declares this element a drop target
 * via data attributes (`lib/branchDragTargets`). Active hover highlights are
 * toggled imperatively on `data-branch-drop-active` by `branchDragFeedback`, so
 * starting or ending a drag triggers zero React re-renders in ref pills or rows. */
export function useBranchRefDrag(
  refName: string,
  options: BranchRefDragOptions,
) {
  const stopPropagation = options.stopPropagation ?? false;

  if (!options.draggable) return { dndProps: { draggable: false as const } };

  const dndProps = {
    // HTML5 dragging stays off — the pointer gesture owns the interaction
    // (native file drag disables HTML5 dnd inside the webview anyway).
    draggable: false as const,
    ...(options.droppable ? refDropTargetAttrs(refName, options.kind) : {}),
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      beginBranchPointerDrag({
        source: { name: refName, kind: options.kind },
        event: e,
        stopPropagation,
      });
    },
  };

  return { dndProps };
}
