import { useCallback, useState } from "react";
import { useDifferenceNavShortcut } from "@/features/review/diff-hunk-nav/shortcuts/useDifferenceNavShortcut";
import { stepHunkIndex } from "./hunkNavModel";

interface NavState {
  key: unknown;
  index: number | null;
  requestId: number;
}

/** State plus Alt+↑ / Alt+↓ handling for hunk navigation. `key` identifies the
 * current diff/review; changing it clears the remembered position. `count` is
 * the number of hunk targets (one file's hunks or a multi-file flattened list). */
export function useHunkNavigation(
  key: unknown,
  count: number,
  enabled = true,
): {
  index: number | null;
  count: number;
  requestId: number | null;
  step: (direction: 1 | -1) => void;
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

  return {
    index: current,
    count,
    requestId: current != null ? state.requestId : null,
    step,
  };
}
