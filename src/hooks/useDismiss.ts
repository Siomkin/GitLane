import { useEffect, useRef, type RefObject } from "react";

/** Why a transient surface was dismissed:
 * - `"outside"`: pointer `mousedown` outside the surface's container ref.
 * - `"escape"`: `Escape` keydown captured on `document` (propagation stopped).
 * - `"blur"`: host window lost focus. */
export type DismissReason = "outside" | "escape" | "blur";

/**
 * Dismiss a transient surface (dropdown, popover) on outside mousedown, the
 * Escape key, or window blur. No-ops while `open` is false. Pass the wrapper
 * element's ref — mousedowns inside it are ignored.
 *
 * `onClose` receives the `DismissReason` and is read through a ref, so the
 * listener effect only re-subscribes when `open` flips (passing an inline
 * `() => setOpen(false)` is fine).
 */
export function useDismiss(
  open: boolean,
  onClose: (reason: DismissReason) => void,
  ref: RefObject<HTMLElement | null>,
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onCloseRef.current("outside");
    };
    // Capture Escape so it dismisses this surface *first* and doesn't also reach a
    // parent's Escape handler (e.g. a popover inside a modal closes the popover,
    // not the whole modal).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current("escape");
      }
    };
    // Capture phase: the title bar's Tauri drag region starts a native window
    // drag on mousedown and the event never bubbles to `document`, and a few
    // controls stop propagation on mousedown — so a bubbling listener misses
    // real outside clicks and the surface stays open.
    const onBlur = () => onCloseRef.current("blur");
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
