import { useCallback, useEffect, useRef, useState } from "react";
import { isMac } from "@/lib/platform";
import { matchesEvent, SHORTCUTS, ShortcutId } from "@/lib/shortcuts";
import { stepHunkIndex, type HunkFocusTarget } from "./hunkNavModel";

const DIFFERENCE_NAV = SHORTCUTS.find((s) => s.id === ShortcutId.DifferenceNav);

/** Text fields and the terminal keep their own arrow keys. */
export const ownsArrowKeys = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.closest("input, textarea, select, [contenteditable], [data-terminal-host]") !== null;

/** Listen for the contextual `DifferenceNav` shortcut (Alt+↑ / Alt+↓) while
 * `enabled`, ignoring events from text inputs and the terminal. */
export function useDifferenceNavShortcut(
  onStep: (direction: 1 | -1) => void,
  enabled: boolean,
): void {
  const stepRef = useRef(onStep);
  stepRef.current = onStep;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || ownsArrowKeys(e.target)) return;
      if (DIFFERENCE_NAV && matchesEvent(DIFFERENCE_NAV, e, isMac)) {
        e.preventDefault();
        stepRef.current(e.code === "ArrowUp" ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

interface NavState {
  key: unknown;
  index: number | null;
  requestId: number;
}

/** State plus Alt+↑ / Alt+↓ handling for hunk navigation. `key` identifies the
 * current diff/review; changing it clears the remembered position. `count` is
 * the number of hunk targets (one file's hunks or a multi-file flattened list). */
export function useHunkNavigation(key: unknown, count: number, enabled = true): {
  index: number | null;
  count: number;
  step: (direction: 1 | -1) => void;
  focus: HunkFocusTarget | null;
} {
  const [state, setState] = useState<NavState>({ key, index: null, requestId: 0 });
  const sameKey = Object.is(state.key, key);
  const current = sameKey && state.index != null && state.index < count ? state.index : null;

  const step = useCallback(
    (direction: 1 | -1) => {
      if (count <= 0) return;
      setState((prev) => {
        const base =
          Object.is(prev.key, key) && prev.index != null && prev.index < count
            ? prev.index
            : null;
        const next = stepHunkIndex(count, base, direction);
        if (next == null) return prev;
        return { key, index: next, requestId: prev.requestId + 1 };
      });
    },
    [count, key],
  );

  useDifferenceNavShortcut(step, enabled);

  const focus =
    current != null ? { hunkIndex: current, requestId: state.requestId } : null;

  return { index: current, count, step, focus };
}
