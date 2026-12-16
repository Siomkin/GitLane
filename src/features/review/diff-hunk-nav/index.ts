// Public API for shared diff-difference navigation. Internal helpers stay
// private to their subfolders.

export { DiffHunkNavButtons } from "./controls/DiffHunkNavButtons";
export { findSplitFocusRow, findUnifiedFocusRow } from "./focus/diffFocus";
export {
  diffNavigationTargets,
  focusScrollKey,
  hunkRowIndices,
  resolveFocusTarget,
  stepHunkIndex,
  type HunkFocusTarget,
} from "./navigation/hunkNavModel";
export { useHunkNavigation } from "./navigation/useHunkNavigation";
export { canHandleDifferenceShortcut } from "./shortcuts/differenceShortcut";
export { useDifferenceNavShortcut } from "./shortcuts/useDifferenceNavShortcut";
