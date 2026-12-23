import { useCallback, useMemo, useReducer } from "react";
import { useDifferenceNavShortcut } from "@/features/review/diff-hunk-nav";
import type { StackedReviewModel } from "@/features/review/stacked-review/stackedReviewRows";
import { stackedNavStops } from "./stackedHunkNav";
import {
  createInitialStackedNavState,
  deriveStackedNavState,
  hasSettledPendingJump,
  StackedNavActionType,
  stackedNavigationReducer,
} from "./stackedNavigationReducer";

/** Hunk navigation for `StackedReview`. Keeps transient state in a pure reducer,
 * commits settled unloaded-file jumps once via `Settle`, and derives epoch
 * resets and sidebar anchors during render (no `useEffect` state sync). */
export function useStackedHunkNavigation(
  surface: string,
  model: StackedReviewModel,
  enabled: boolean,
  selectedFilePath: string | null = null,
  fileSelectionRequestId = 0,
): {
  disabled: boolean;
  step: (direction: 1 | -1) => void;
  scrollToIndex: number | null;
  scrollToKey: string | null;
  pendingFilePath: string | null;
} {
  const stops = useMemo(() => stackedNavStops(model), [model]);
  const [state, dispatch] = useReducer(
    stackedNavigationReducer,
    undefined,
    () => createInitialStackedNavState(surface, fileSelectionRequestId),
  );

  const inputs = useMemo(
    () => ({
      surface,
      selectedFilePath,
      fileSelectionRequestId,
      stops,
      headerIndexByPath: model.headerIndexByPath,
    }),
    [fileSelectionRequestId, model.headerIndexByPath, selectedFilePath, stops, surface],
  );

  // Consume a settled pending jump immediately during render (React's
  // documented render-time state adjustment) so `pending` is cleared once and
  // later collapse or cache eviction can never resurrect it.
  if (hasSettledPendingJump(state, inputs)) {
    dispatch({ type: StackedNavActionType.Settle, inputs });
  }

  const derived = useMemo(
    () => deriveStackedNavState(state, inputs),
    [inputs, state],
  );

  const step = useCallback(
    (direction: 1 | -1) => {
      dispatch({ type: StackedNavActionType.Step, direction, inputs });
    },
    [inputs],
  );

  useDifferenceNavShortcut(step, enabled && stops.length > 0);

  return {
    disabled: stops.length === 0,
    step,
    scrollToIndex: derived.scrollToIndex,
    scrollToKey: derived.scrollToKey,
    pendingFilePath: derived.pendingFilePath,
  };
}
