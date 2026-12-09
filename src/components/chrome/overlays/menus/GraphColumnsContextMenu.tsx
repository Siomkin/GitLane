import { useRef } from "react";
import { useDismiss } from "@/hooks/useDismiss";
import { graphColumnsMenuOf, useUi } from "@/store/ui";
import { Backdrop, useFittedMenuPosition } from "@/components/chrome/overlays/shared";
import { GraphColumnsChecklist } from "@/features/graph/columns/GraphColumnsChecklist";

/** Right-click context menu on the commit-history header bar / column header.
 * Stays open as the user toggles multiple columns; closes on backdrop click or
 * Escape. */
export function GraphColumnsContextMenu() {
  const menu = useUi(graphColumnsMenuOf);
  const close = useUi((s) => s.closeOverlays);
  const panelRef = useRef<HTMLDivElement>(null);
  useDismiss(menu !== null, close, panelRef);
  const pos = useFittedMenuPosition(menu?.x ?? 0, menu?.y ?? 0, panelRef, [menu !== null]);

  if (!menu) return null;

  return (
    <>
      <Backdrop onClick={close} z={49} />
      <div
        ref={panelRef}
        role="menu"
        className="fixed z-50 overflow-y-auto rounded-xl border border-black/10 bg-white shadow-[0_18px_44px_-8px_rgba(0,0,0,0.42)] dark:border-white/10 dark:bg-neutral-800"
        style={{
          left: pos.left,
          top: pos.top,
          maxHeight: pos.maxHeight,
          animation: "gp-pop .12s ease-out",
        }}
      >
        <GraphColumnsChecklist variant="menu" />
      </div>
    </>
  );
}
