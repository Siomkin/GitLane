// Pure state machine for stacked-review hunk navigation. Epoch resets and
// sidebar anchoring are derived during render; pending unloaded-file jumps are
// consumed exactly once through an explicit `Settle` transition so later
// collapse or eviction can never resurrect or reinterpret a finished jump.

import {
  resolveSettledPending,
  StackedStopKind,
  stepStackedStop,
  type PendingFileJump,
  type StackedNavStop,
} from "./stackedHunkNav";

export interface StackedNavInputs {
  surface: string;
  selectedFilePath: string | null;
  fileSelectionRequestId: number;
  stops: readonly StackedNavStop[];
  headerIndexByPath: ReadonlyMap<string, number>;
}

export interface StackedNavState {
  surface: string;
  selectionRequestId: number;
  activeKey: string | null;
  activeFilePath: string | null;
  requestId: number;
  pending: PendingFileJump | null;
}

export interface DerivedStackedNav {
  activeKey: string | null;
  activeFilePath: string | null;
  anchorFilePath: string | null;
  pending: PendingFileJump | null;
  pendingFilePath: string | null;
  scrollToIndex: number | null;
  scrollToKey: string | null;
}

export const StackedNavActionType = {
  Step: "step",
  Settle: "settle",
} as const;

export type StackedNavAction =
  | {
      type: typeof StackedNavActionType.Step;
      direction: 1 | -1;
      inputs: StackedNavInputs;
    }
  | {
      type: typeof StackedNavActionType.Settle;
      inputs: StackedNavInputs;
    };

export function createInitialStackedNavState(
  surface: string,
  fileSelectionRequestId: number,
): StackedNavState {
  return {
    surface,
    selectionRequestId: fileSelectionRequestId,
    activeKey: null,
    activeFilePath: null,
    requestId: 0,
    pending: null,
  };
}

/** Whether `state` holds a current-epoch pending unloaded-file jump whose
 * target file is no longer unloaded in `inputs.stops` and is ready to settle. */
export function hasSettledPendingJump(
  state: StackedNavState,
  inputs: StackedNavInputs,
): boolean {
  if (!state.pending) return false;
  if (
    state.surface !== inputs.surface ||
    state.selectionRequestId !== inputs.fileSelectionRequestId
  ) {
    return false;
  }
  return !inputs.stops.some(
    (s) => s.kind === StackedStopKind.Unloaded && s.filePath === state.pending!.filePath,
  );
}

/** Project the stored navigation state against the latest render inputs.
 * Changing `surface` or `fileSelectionRequestId` invalidates any prior active
 * stop / pending jump and anchors to `selectedFilePath`. */
export function deriveStackedNavState(
  state: StackedNavState,
  inputs: StackedNavInputs,
): DerivedStackedNav {
  const { surface, selectedFilePath, fileSelectionRequestId, stops } = inputs;
  const isCurrentEpoch =
    state.surface === surface && state.selectionRequestId === fileSelectionRequestId;

  if (!isCurrentEpoch || state.requestId === 0) {
    return {
      activeKey: null,
      activeFilePath: null,
      anchorFilePath: selectedFilePath,
      pending: null,
      pendingFilePath: null,
      scrollToIndex: null,
      scrollToKey: null,
    };
  }

  const activeStop =
    state.activeKey != null ? stops.find((s) => s.key === state.activeKey) : undefined;
  return {
    activeKey: state.activeKey,
    activeFilePath: state.activeFilePath,
    anchorFilePath: null,
    pending: state.pending,
    pendingFilePath: state.pending?.filePath ?? null,
    scrollToIndex: activeStop?.rowIndex ?? null,
    scrollToKey: `${state.requestId}:step`,
  };
}

function settlePendingTransition(
  state: StackedNavState,
  inputs: StackedNavInputs,
): StackedNavState {
  if (!hasSettledPendingJump(state, inputs) || !state.pending) return state;
  const headerIdx = inputs.headerIndexByPath.get(state.pending.filePath);
  const { target, nextPending } = resolveSettledPending(
    inputs.stops,
    state.pending,
    headerIdx,
  );
  if (!target) {
    return { ...state, pending: null };
  }
  return {
    surface: inputs.surface,
    selectionRequestId: inputs.fileSelectionRequestId,
    activeKey: target.key,
    activeFilePath: target.filePath,
    requestId: state.requestId + 1,
    pending: nextPending,
  };
}

/** Pure transitions for user-initiated steps and one-shot settlement of
 * pending unloaded-file jumps. */
export function stackedNavigationReducer(
  state: StackedNavState,
  action: StackedNavAction,
): StackedNavState {
  if (action.type === StackedNavActionType.Settle) {
    return settlePendingTransition(state, action.inputs);
  }

  const { direction, inputs } = action;
  if (inputs.stops.length === 0) return state;

  const base = hasSettledPendingJump(state, inputs)
    ? settlePendingTransition(state, inputs)
    : state;
  const derived = deriveStackedNavState(base, inputs);

  if (derived.pending) {
    return {
      surface: inputs.surface,
      selectionRequestId: inputs.fileSelectionRequestId,
      activeKey: derived.activeKey,
      activeFilePath: derived.activeFilePath,
      requestId: base.requestId,
      pending: {
        ...derived.pending,
        queuedSteps: [...derived.pending.queuedSteps, direction],
      },
    };
  }

  const anchorHeaderRowIndex =
    derived.anchorFilePath != null
      ? inputs.headerIndexByPath.get(derived.anchorFilePath)
      : undefined;
  const next = stepStackedStop(
    inputs.stops,
    derived.activeKey,
    derived.activeFilePath,
    direction,
    anchorHeaderRowIndex,
  );
  if (!next) return base;

  return {
    surface: inputs.surface,
    selectionRequestId: inputs.fileSelectionRequestId,
    activeKey: next.key,
    activeFilePath: next.filePath,
    requestId: base.requestId + 1,
    pending:
      next.kind === StackedStopKind.Unloaded
        ? {
            filePath: next.filePath,
            direction,
            visitedFiles: [next.filePath],
            queuedSteps: [],
          }
        : null,
  };
}
