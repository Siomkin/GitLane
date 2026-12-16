import { useCallback, useEffect, useMemo, useState } from "react";
import type { StackedReviewModel } from "@/features/review/stackedReviewRows";
import {
  nextStopAfterSettledEmpty,
  stackedNavStops,
  stepStackedStop,
} from "./stackedHunkNav";
import { useDifferenceNavShortcut } from "./useHunkNavigation";

interface PendingFileJump {
  filePath: string;
  direction: 1 | -1;
  visitedFiles: readonly string[];
}

interface StackedNavState {
  surface: string;
  activeKey: string | null;
  activeFilePath: string | null;
  scrollToIndex: number | null;
  requestId: number;
  pending: PendingFileJump | null;
}

const INITIAL_STATE = (surface: string): StackedNavState => ({
  surface,
  activeKey: null,
  activeFilePath: null,
  scrollToIndex: null,
  requestId: 0,
  pending: null,
});

/** Hunk navigation for `StackedReview`. Tracks the active stop by stable row
 * key so loading/evicting offscreen files never drifts the position, and
 * scrolls unloaded/evicted files into view before landing on their first or
 * last hunk once their diff settles. */
export function useStackedHunkNavigation(
  surface: string,
  model: StackedReviewModel,
  enabled: boolean,
): {
  disabled: boolean;
  step: (direction: 1 | -1) => void;
  scrollToIndex: number | null;
  scrollToKey: number | null;
} {
  const stops = useMemo(() => stackedNavStops(model), [model]);
  const [state, setState] = useState<StackedNavState>(() => INITIAL_STATE(surface));

  const step = useCallback(
    (direction: 1 | -1) => {
      if (stops.length === 0) return;
      setState((prev) => {
        const sameSurface = prev.surface === surface;
        const activeKey = sameSurface ? prev.activeKey : null;
        const activeFilePath = sameSurface ? prev.activeFilePath : null;
        const next = stepStackedStop(stops, activeKey, activeFilePath, direction);
        if (!next) return prev;
        return {
          surface,
          activeKey: next.key,
          activeFilePath: next.filePath,
          scrollToIndex: next.rowIndex,
          requestId: prev.requestId + 1,
          pending:
            next.kind === "unloaded"
              ? { filePath: next.filePath, direction, visitedFiles: [next.filePath] }
              : null,
        };
      });
    },
    [stops, surface],
  );

  // When a step landed on an unloaded/evicted file header, wait until that
  // file's diff settles and then jump to its first (forward) or last (backward)
  // hunk — or keep stepping if the file settled with zero hunks (e.g. binary).
  useEffect(() => {
    const pending = state.surface === surface ? state.pending : null;
    if (!pending) return;
    const stillUnloaded = stops.some(
      (s) => s.kind === "unloaded" && s.filePath === pending.filePath,
    );
    if (stillUnloaded) return;

    const fileHunks = stops.filter(
      (s) => s.kind === "hunk" && s.filePath === pending.filePath,
    );
    if (fileHunks.length > 0) {
      const target =
        pending.direction === 1 ? fileHunks[0] : fileHunks[fileHunks.length - 1];
      setState((prev) => {
        if (prev.surface !== surface || prev.pending !== pending) return prev;
        return {
          surface,
          activeKey: target.key,
          activeFilePath: target.filePath,
          scrollToIndex: target.rowIndex,
          requestId: prev.requestId + 1,
          pending: null,
        };
      });
      return;
    }

    const headerIdx = model.headerIndexByPath.get(pending.filePath);
    const next = nextStopAfterSettledEmpty(stops, headerIdx, pending.direction);
    setState((prev) => {
      if (prev.surface !== surface || prev.pending !== pending) return prev;
      if (
        !next ||
        (next.kind === "unloaded" && pending.visitedFiles.includes(next.filePath))
      ) {
        return { ...prev, pending: null };
      }
      return {
        surface,
        activeKey: next.key,
        activeFilePath: next.filePath,
        scrollToIndex: next.rowIndex,
        requestId: prev.requestId + 1,
        pending:
          next.kind === "unloaded"
            ? {
                filePath: next.filePath,
                direction: pending.direction,
                visitedFiles: [...pending.visitedFiles, next.filePath],
              }
            : null,
      };
    });
  }, [model.headerIndexByPath, state.pending, state.surface, stops, surface]);

  useDifferenceNavShortcut(step, enabled && stops.length > 0);

  const sameSurface = state.surface === surface;
  return {
    disabled: stops.length === 0,
    step,
    scrollToIndex: sameSurface ? state.scrollToIndex : null,
    scrollToKey: sameSurface && state.scrollToIndex != null ? state.requestId : null,
  };
}
