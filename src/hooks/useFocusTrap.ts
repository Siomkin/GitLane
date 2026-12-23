import { useEffect, type RefObject } from "react";

/** Focusable descendants, in DOM order, that Tab can reach. */
const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Our portaled popups (`ui/menu`, `ui/popover`). Base UI manages focus inside
 * them, so the trap of the dialog that opened one leaves Tab alone there. */
const POPUP = '[data-slot="popover-positioner"], [data-slot="menu-positioner"]';

function queryFocusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
}

/**
 * Trap keyboard focus inside a modal surface while `active`, so keyboard and
 * screen-reader users can't Tab out to the inert content behind it — the piece
 * `role="dialog"` alone doesn't provide. This is the tested, jsdom-friendly
 * alternative to a native `<dialog>`/`showModal()` (unimplemented in jsdom).
 * Dialogs don't call this directly: `ModalFrame` owns the whole modality
 * contract (GL-350) and drives `active` from its own prop, so a window that
 * raises a nested overlay (Settings) yields the trap along with Escape.
 *
 * On activation it moves focus inside only if it isn't already there, so a
 * child's `autoFocus` (React focuses it during commit, before this effect runs)
 * keeps ownership of the initial target. On deactivation it restores focus to
 * whatever was focused before the dialog opened.
 *
 * jsdom has no layout, so visibility can't be probed via `offsetParent`; the
 * modals here mount their focusables conditionally (not `display:none`), so
 * "present in the DOM" is a sound proxy for "focusable".
 */
export function useFocusTrap(active: boolean, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const container = ref.current;
    if (!active || !container) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    // Seed focus only when nothing inside already has it (honours a child's autoFocus).
    if (!container.contains(document.activeElement)) {
      (queryFocusables(container)[0] ?? container).focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || document.activeElement?.closest(POPUP)) return;
      const items = queryFocusables(container);
      if (items.length === 0) {
        // Nothing to cycle through — keep focus pinned to the container.
        e.preventDefault();
        container.focus();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const idx = items.indexOf(document.activeElement as HTMLElement);
      // Wrap at the ends, and pull focus back in when it is anywhere else.
      if (idx === -1 || idx === (e.shiftKey ? 0 : items.length - 1)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      previouslyFocused?.focus?.();
    };
  }, [active, ref]);
}
