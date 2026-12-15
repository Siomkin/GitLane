import { useEffect, type RefObject } from "react";

/** Focusable descendants, in DOM order, that Tab can reach. */
const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface CompanionPopover {
  trigger: HTMLElement;
  popover: HTMLElement;
}

const companionsByOwner = new WeakMap<HTMLElement, Set<CompanionPopover>>();

/** Register a portaled popover as part of its enclosing modal's keyboard focus
 * scope so Tab/Shift+Tab flows seamlessly from the trigger into the popover
 * and back out to the modal rather than getting trapped or yanked away. */
export function registerFocusTrapPopover(
  owner: HTMLElement,
  trigger: HTMLElement,
  popover: HTMLElement,
): () => void {
  let set = companionsByOwner.get(owner);
  if (!set) {
    set = new Set();
    companionsByOwner.set(owner, set);
  }
  const entry: CompanionPopover = { trigger, popover };
  set.add(entry);
  return () => {
    set?.delete(entry);
    if (set && set.size === 0) {
      companionsByOwner.delete(owner);
    }
  };
}

function queryFocusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
}

function collectScopedFocusables(container: HTMLElement): {
  items: HTMLElement[];
  companions: CompanionPopover[];
} {
  const companions = Array.from(companionsByOwner.get(container) ?? []);
  const base = queryFocusables(container);
  if (companions.length === 0) return { items: base, companions };

  const items: HTMLElement[] = [];
  const inserted = new Set<CompanionPopover>();

  for (let i = 0; i < base.length; i++) {
    const el = base[i];
    items.push(el);
    const nextEl = base[i + 1];
    for (const companion of companions) {
      if (inserted.has(companion)) continue;
      if (companion.trigger.contains(el) && (!nextEl || !companion.trigger.contains(nextEl))) {
        items.push(...queryFocusables(companion.popover));
        inserted.add(companion);
      }
    }
  }

  for (const companion of companions) {
    if (!inserted.has(companion)) {
      items.push(...queryFocusables(companion.popover));
    }
  }

  return { items, companions };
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
      if (e.key !== "Tab") return;
      const { items, companions } = collectScopedFocusables(container);
      if (items.length === 0) {
        // Nothing to cycle through — keep focus pinned to the container.
        e.preventDefault();
        container.focus();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const el = document.activeElement as HTMLElement | null;
      const inContainer = el ? container.contains(el) : false;
      const inCompanion = el ? companions.some((c) => c.popover.contains(el)) : false;

      if (!inContainer && !inCompanion) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }

      const idx = el ? items.indexOf(el) : -1;
      if (idx === -1) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }

      const nextIdx = e.shiftKey
        ? (idx - 1 + items.length) % items.length
        : (idx + 1) % items.length;
      const nextEl = items[nextIdx];

      // Intercept whenever Tab wraps the modal OR crosses between the modal DOM
      // and a portaled companion popover (native Tab order doesn't bridge them).
      const wraps = e.shiftKey ? idx === 0 : idx === items.length - 1;
      const nextInCompanion = companions.some((c) => c.popover.contains(nextEl));
      if (wraps || inCompanion || nextInCompanion) {
        e.preventDefault();
        nextEl.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      previouslyFocused?.focus?.();
    };
  }, [active, ref]);
}
