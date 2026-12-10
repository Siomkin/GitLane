// The range view's knobs (issue #692): which inspector a multi-commit
// selection shows, the range's display direction, and its one IPC read. Their
// own module — the commit-selection actions stay under the size ceiling, and
// the knobs belong to the range route the way compare/file-history own theirs.
// All three re-route what is *displayed* without ever touching the selection.

import { api, type CompareResult } from "@/lib/api";
import type { SelectionViewMode } from "@/store/selection";
import type { RepoGet, RepoSet, RepoState } from "@/store/repoTypes";
import { useUi } from "@/store/ui";

/** Reload the open committed file's diff under the current route. The view
 * knobs change the route without changing the selection, so an already-open
 * diff would otherwise keep the previous view's semantics. */
function refetchOpenCommitDiff(get: RepoGet): void {
  const { selectedFile } = get();
  if (selectedFile?.source === "commit") void get().reselectFile(selectedFile.path, "commit");
}

export function createSelectionViewActions(
  set: RepoSet,
  get: RepoGet,
): Pick<RepoState, "setSelectionView" | "swapRangeDirection" | "fetchRangeFiles"> {
  return {
    // Switch a multi-commit selection between the merged union (default) and
    // the accumulated range view. Persisted on `useUi` so the user's choice
    // carries to future selections and restarts; a no-op when already active.
    setSelectionView: (mode: SelectionViewMode) => {
      const ui = useUi.getState();
      if (ui.selectionView === mode) return;
      ui.setSelectionView(mode);
      refetchOpenCommitDiff(get);
    },

    // Flip the range view's display direction: the newest pick becomes the diff
    // base. The route derives its base/head from `rangeSwapped`, so flipping
    // re-routes the open file's diff and the inspector's file list.
    swapRangeDirection: () => {
      set((s) => ({ rangeSwapped: !s.rangeSwapped }));
      refetchOpenCommitDiff(get);
    },

    // One compare_refs read for the range view's current endpoints. The range
    // inspector owns the result — presentation-local, unlike the merged union
    // (see repoSelectionDiff.ts), because the list follows the displayed
    // direction and dies with the view. This action exists so the IPC call
    // stays inside the store boundary. Resolves null when no repo is open.
    fetchRangeFiles: (base: string, head: string): Promise<CompareResult | null> => {
      const { summary } = get();
      if (!summary) return Promise.resolve(null);
      return api.compareRefs(summary.path, base, head);
    },
  };
}
