// Open-state + viewport-fixed position for menus inside scrollable change
// surfaces. Fixed positioning escapes overflow clipping; the placement is
// chosen by the caller so controls near the top open down and composer
// controls near the bottom open up.
//
// The menu is rendered through the `portal()` helper into the app root on
// purpose: a `position: fixed` element is only viewport-anchored when no
// ancestor establishes a containing block. Any ancestor `transform` — e.g. the
// `translateY(...)` on virtualized review rows (StackedReviewList) — retargets
// `fixed` to that ancestor's box, so the coordinates computed here from the
// trigger's `getBoundingClientRect()` (which are viewport-relative) land in the
// wrong place. WebView engines differ in how visibly this misfires (it showed
// up on Linux/WebKitGTK and Windows/WebView2 while looking fine on
// macOS/WebKit), so portaling out of the transformed subtree makes the
// placement correct on every platform.
//
// The portal host is the untransformed `.gp-root` element, NOT `document.body`:
// theming lives on `.gp-root` (the `.dark` class and the `--accent` custom
// properties both scope to it), so a body-level portal would render the menu
// un-accented and always in light mode. `.gp-root` has no containing-block
// transform, and `fixed` isn't clipped by its `overflow-hidden`, so anchoring
// stays viewport-correct while the theme context is preserved.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { registerFocusTrapPopover } from "@/hooks/useFocusTrap";
import { isImeKey } from "@/lib/ime";

const VIEWPORT_MARGIN = 8;
const POPOVER_GAP = 6;

export function useFixedPopover({
  align = "right",
  placement = "up",
}: {
  align?: "left" | "right";
  placement?: "up" | "down";
} = {}) {
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerElRef = useRef<HTMLElement | null>(null);
  const anchorRectRef = useRef<DOMRect | null>(null);
  const open = position !== null;

  const restoreTriggerFocus = useCallback(() => {
    const trigger = triggerElRef.current;
    if (trigger && trigger.isConnected) {
      trigger.focus();
    }
  }, []);

  const close = useCallback(() => {
    const hadFocusInMenu =
      document.activeElement instanceof Node &&
      Boolean(menuRef.current?.contains(document.activeElement));
    setPosition(null);
    if (hadFocusInMenu) {
      restoreTriggerFocus();
    }
  }, [restoreTriggerFocus]);

  // Measure the rendered popover before paint — and re-measure on resize — so a
  // trigger near any viewport edge flips when there is more room on the opposite
  // side, preserves `bottom` anchoring for upward-opening menus, and stays
  // clamped inside the viewport even when async content expands the menu.
  useLayoutEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    if (!menu) return;

    const reposition = () => {
      const anchor = anchorRectRef.current;
      if (!anchor) return;

      const menuRect = menu.getBoundingClientRect();
      const width = menuRect.width || menu.offsetWidth;
      const height = menuRect.height || menu.offsetHeight;
      if (width === 0 && height === 0) return;

      const spaceBelow = window.innerHeight - anchor.bottom - POPOVER_GAP - VIEWPORT_MARGIN;
      const spaceAbove = anchor.top - POPOVER_GAP - VIEWPORT_MARGIN;
      const openDown =
        placement === "down"
          ? spaceBelow >= height || spaceBelow >= spaceAbove
          : spaceAbove < height && spaceBelow > spaceAbove;

      const rawLeft = align === "right" ? anchor.right - width : anchor.left;
      const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
      const left = Math.min(Math.max(VIEWPORT_MARGIN, rawLeft), maxLeft);

      if (openDown) {
        const rawTop = anchor.bottom + POPOVER_GAP;
        const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
        const top = Math.min(Math.max(VIEWPORT_MARGIN, rawTop), maxTop);
        setPosition((prev) =>
          prev && prev.top === top && prev.left === left && prev.bottom === undefined && prev.right === undefined
            ? prev
            : { top, left },
        );
      } else {
        const rawBottom = window.innerHeight - anchor.top + POPOVER_GAP;
        const maxBottom = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
        const bottom = Math.min(Math.max(VIEWPORT_MARGIN, rawBottom), maxBottom);
        setPosition((prev) =>
          prev && prev.bottom === bottom && prev.left === left && prev.top === undefined && prev.right === undefined
            ? prev
            : { bottom, left },
        );
      }
    };

    reposition();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reposition);
    observer.observe(menu);
    return () => observer.disconnect();
  }, [open, align, placement]);

  useEffect(() => {
    if (!open) return;

    const ownerDialog = ref.current?.closest<HTMLElement>('[role="dialog"]') ?? null;
    const unregisterFocusScope =
      ownerDialog && ref.current && menuRef.current
        ? registerFocusTrapPopover(ownerDialog, ref.current, menuRef.current)
        : null;

    // Treat the trigger wrapper and the portaled menu as one logical surface:
    // the menu lives outside `ref` in the DOM, so both must be consulted before
    // deciding a pointer/scroll event is "outside". Read `.current` at event
    // time (defined inside the effect) so the listeners always see live nodes.
    const isInside = (target: EventTarget | null) =>
      target instanceof Node &&
      Boolean(ref.current?.contains(target) || menuRef.current?.contains(target));
    const onDown = (event: MouseEvent) => {
      if (!isInside(event.target)) setPosition(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isImeKey(event)) {
        event.stopPropagation();
        setPosition(null);
        restoreTriggerFocus();
      }
    };
    const onScroll = (event: Event) => {
      if (isInside(event.target)) return;
      setPosition(null);
    };
    const onResize = () => setPosition(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      unregisterFocusScope?.();
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, restoreTriggerFocus]);

  const toggle = (event: ReactMouseEvent<HTMLElement>) => {
    triggerElRef.current = event.currentTarget;
    const rect = event.currentTarget.getBoundingClientRect();
    anchorRectRef.current = rect;
    setPosition((previous) => {
      if (previous) return null;
      const vertical = placement === "up"
        ? { bottom: window.innerHeight - rect.top + POPOVER_GAP }
        : { top: rect.bottom + POPOVER_GAP };
      const horizontal = align === "right"
        ? { right: window.innerWidth - rect.right }
        : { left: rect.left };
      return { ...vertical, ...horizontal };
    });
  };

  // A render function, not a component: it invokes `createPortal` inside the
  // consumer's own render so the menu reconciles as part of that component and
  // isn't remounted whenever this hook re-runs (a fresh component identity per
  // render would unmount/remount the open menu). The argument is a callback so
  // the menu's children are only constructed while open — passing an element
  // directly would build the whole subtree every render even when closed.
  const hostRef = useRef<HTMLElement | null>(null);
  const portal = (render: () => ReactNode) => {
    if (!open) return null;
    hostRef.current ??= document.querySelector<HTMLElement>(".gp-root") ?? document.body;
    return createPortal(render(), hostRef.current);
  };

  return {
    ref,
    menuRef,
    open,
    menuStyle: position ?? undefined,
    toggle,
    close,
    portal,
  };
}
