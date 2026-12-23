import { useCallback, useState } from "react";
import { useDifferenceNavShortcut } from "@/features/review/diff-hunk-nav/shortcuts/useDifferenceNavShortcut";
import { stepHunkIndex } from "./hunkNavModel";

interface NavState {
  key: unknown;
  index: number | null;
  requestId: number;
}

/** `index` while it still exists. When a refresh leaves fewer targets, `clamp`
 * keeps the last one rather than losing the position. */
function positionWithin(index: number | null, count: number, clamp: boolean): number | null {
  if (index == null || count <= 0) return null;
  if (index < count) return index;
  return clamp ? count - 1 : null;
}

/** State plus Alt+↑ / Alt+↓ handling for hunk navigation. `key` identifies the
 * current diff/review; changing it clears the remembered position. `count` is
 * the number of hunk targets (one file's hunks or a multi-file flattened list).
 * `landOnFirst` starts each key on its first target instead of on none; its key
 * must then survive background refreshes, or every refresh would land again. */
export function useHunkNavigation(
  key: unknown,
  count: number,
  enabled = true,
  { landOnFirst = false }: { landOnFirst?: boolean } = {},
): {
  index: number | null;
  count: number;
  requestId: number | null;
  step: (direction: 1 | -1) => void;
} {
  const lands = landOnFirst && count > 0;
  const [state, setState] = useState<NavState>({
    key,
    index: lands ? 0 : null,
    requestId: lands ? 1 : 0,
  });
  // Adjusted during render (not in an effect) so a diff never paints at line 1
  // before jumping. The second case is a diff whose targets arrive after its key.
  if (!Object.is(state.key, key) || (lands && state.index == null)) {
    setState({
      key,
      index: lands ? 0 : null,
      requestId: state.requestId + (lands ? 1 : 0),
    });
  }
  const current = positionWithin(state.index, count, landOnFirst);

  const step = useCallback(
    (direction: 1 | -1) => {
      if (count <= 0) return;
      setState((prev) => {
        const next = stepHunkIndex(
          count,
          positionWithin(prev.index, count, landOnFirst),
          direction,
        );
        if (next == null) return prev;
        return { ...prev, index: next, requestId: prev.requestId + 1 };
      });
    },
    [count, landOnFirst],
  );

  useDifferenceNavShortcut(step, enabled);

  return {
    index: current,
    count,
    requestId: current != null ? state.requestId : null,
    step,
  };
}
