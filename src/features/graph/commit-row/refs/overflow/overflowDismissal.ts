import type { PopoverChangeEventDetails } from "@/components/ui/popover";

const DISMISS_GUARD_REASONS = new Set<string>(["outside-press", "escape-key", "focus-out"]);

export function asElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

export function isSameRowCombinedPill(
  target: EventTarget | null,
  anchor: HTMLElement | null,
): boolean {
  const el = asElement(target);
  return Boolean(el && anchor?.contains(el) && el.closest("[data-combined-ref-base]"));
}

/** Decide whether a Base UI popover close event should be cancelled:
 * - While a global context menu is open outside the popover, keep the popover
 *   mounted so menu clicks or Escape dismiss the menu first.
 * - Pressing or moving focus to a collapsed combined pill on the same row is
 *   owned by `CombinedRefPill`'s onClick (`toggleRowGroup`), so cancel
 *   `outside-press` and `focus-out` to avoid closing right before click reopens. */
export function shouldCancelPopoverDismiss(
  eventDetails: PopoverChangeEventDetails,
  anchor: HTMLElement | null,
  hasActiveMenu: boolean,
): boolean {
  if (DISMISS_GUARD_REASONS.has(eventDetails.reason) && hasActiveMenu) {
    return true;
  }
  if (eventDetails.reason === "outside-press") {
    const target = eventDetails.event instanceof Event ? eventDetails.event.target : null;
    if (isSameRowCombinedPill(target, anchor)) return true;
  }
  if (eventDetails.reason === "focus-out") {
    const related =
      eventDetails.event instanceof FocusEvent ? eventDetails.event.relatedTarget : null;
    if (isSameRowCombinedPill(related ?? document.activeElement, anchor)) return true;
  }
  return false;
}
