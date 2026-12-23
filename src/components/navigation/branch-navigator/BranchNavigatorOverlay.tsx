import { useEffect, useRef, type RefObject } from "react";
import { isImeKey } from "@/lib/ime";
import { overlayOpenDialogs, overlayOpenWindows, useUi } from "@/store/ui";
import { BranchNavigator, NavMode } from "./BranchNavigator";

function isInsideNavTrigger(target: EventTarget | null): boolean {
  const el =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;
  return Boolean(el?.closest("[data-nav-trigger]"));
}

/** Dismiss the floating overlay on Escape, outside mousedown, or window blur —
 * matching `useDismiss`'s capture-phase semantics while ignoring presses on the
 * ActionBar's `[data-nav-trigger]` button so clicking the trigger toggles cleanly
 * without a close-then-reopen race. */
function useOverlayDismiss(
  open: boolean,
  onClose: () => void,
  ref: RefObject<HTMLElement | null>,
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node) || isInsideNavTrigger(e.target)) {
        return;
      }
      onCloseRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isImeKey(e)) {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    const onBlur = () => onCloseRef.current();
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [open, ref]);
}

/** Full-height floating branch navigator overlay anchored to the left edge of
 * the workspace over the commit graph (no grid reflow). Dismisses on Escape,
 * outside press, or ref selection, standing down while a row context menu or
 * modal dialog raised from the navigator is open. */
export function BranchNavigatorOverlay() {
  const navOpen = useUi((s) => s.navOpen);
  const closeNav = useUi((s) => s.closeNav);
  const navOverlayBlocking = useUi(
    (s) => s.menu !== null || overlayOpenDialogs(s) || overlayOpenWindows(s),
  );
  const overlayRef = useRef<HTMLDivElement>(null);

  useOverlayDismiss(navOpen && !navOverlayBlocking, closeNav, overlayRef);

  if (!navOpen) return null;

  return (
    <div
      ref={overlayRef}
      data-nav-overlay=""
      className="absolute top-0 bottom-2.5 left-2.5 z-30 flex w-[520px] max-w-[calc(100%-20px)] flex-col overflow-hidden rounded-xl border border-black/10 bg-white shadow-[0_18px_44px_-8px_rgba(0,0,0,0.38)] dark:border-white/10 dark:bg-neutral-800"
    >
      <BranchNavigator mode={NavMode.Overlay} />
    </div>
  );
}
