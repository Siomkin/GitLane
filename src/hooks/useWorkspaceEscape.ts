import { useEffect, useRef } from "react";
import { overlayOpen, useUi } from "@/store/ui";

/** Bubble-phase Escape handler for center-pane workspaces (diff review,
 * read-only file viewer). Listening on `window` in the bubble phase lets
 * transient menus/popovers (Base UI handles Escape on `document` and stops
 * its propagation) claim Escape first so one keypress closes only the open
 * menu. Also stands down when disabled, already prevented, during IME
 * composition, while a store-tracked overlay owns the keyboard, or while focus
 * sits inside text entry or the embedded terminal. */
export function useWorkspaceEscape(onEscape: () => void, enabled = true) {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    if (!enabled) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (e.isComposing || e.keyCode === 229) return;
      if (overlayOpen(useUi.getState())) return;
      // Modal surfaces outside useUi (SshPromptDialog, OverlayBoundary error
      // fallback) still mount ModalFrame with role="dialog" aria-modal="true".
      if (document.querySelector('[role="dialog"][aria-modal="true"]') !== null) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.closest("input, textarea, select, [contenteditable]") ||
          target.closest("[data-terminal-host]"))
      ) {
        return;
      }
      e.preventDefault();
      onEscapeRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);
}
