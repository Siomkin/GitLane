// Selecting what the workspace shows: a commit (or a multi-commit range), the
// working tree, and the file inside that selection whose diff the review pane
// renders. The reveal/return-to-graph navigation lives here too, since it is
// the same selection being pointed at from elsewhere.

import { api } from "@/lib/api";
import type { DiffWhitespace } from "@/lib/ui";
import { invalidateFileDiffReconciles } from "@/store/repoFileDiff";
import { repoSessionIsCurrent } from "@/store/repoGuards";
import { publishedRepoSession } from "@/store/repoRequests";
import type { FileHistoryGenerations } from "@/store/repoSelection/generations";
import {
  fetchInspectFileDiff,
  fetchInspectFileList,
} from "@/store/repoSelection/inspectFiles";
import { loadSelectionUnion } from "@/store/repoSelectionDiff";
import {
  buildCommitBatchPlan,
  COMMIT_DIFF_ROUTE,
  commitDiffRoute,
  computeSelection,
  sameCommitDiffRoute,
  workingRange,
  WIP_SELECTION_ID,
  type CommitDiffRoute,
} from "@/store/selection";
import { ChangeSource, type RepoGet, type RepoSet, type RepoState } from "@/store/repoTypes";
import { useUi } from "@/store/ui";

/** Order-independent identity of a multi-commit selection. The union is
 * order-independent (the backend re-sorts by ancestry) and `refresh` can
 * re-publish the same set reordered, so a stale-response guard must compare the
 * *set* — an order-sensitive key would make a slow per-file fetch bail and leave
 * the diff pane stuck on `loading`. */
const selectionKey = (diff?: { commits: string[]; workingBase?: string | null } | null): string | null =>
  diff ? `${diff.workingBase ?? ""}|${[...diff.commits].sort().join(",")}` : null;

function fileDiffForRoute(
  repoPath: string,
  path: string,
  route: CommitDiffRoute,
  full: boolean | undefined,
  whitespace: DiffWhitespace,
  wholeFile: boolean,
) {
  switch (route.kind) {
    case COMMIT_DIFF_ROUTE.WorkingUnion:
      return api.compareFileDiff(repoPath, route.base, null, path, full, whitespace, wholeFile);
    case COMMIT_DIFF_ROUTE.Selection:
      return api.selectionDiffFile(repoPath, route.commits, path, full, whitespace, wholeFile);
    case COMMIT_DIFF_ROUTE.Range:
      return api.compareFileDiff(repoPath, route.base, route.head, path, full, whitespace, wholeFile);
    case COMMIT_DIFF_ROUTE.Commit:
      return api.commitFileDiff(repoPath, route.oid, path, full, whitespace, wholeFile);
    case COMMIT_DIFF_ROUTE.Working:
      return api.fileDiff(repoPath, path, route.staged, full, whitespace, wholeFile);
  }
}

/** Load `file`'s diff for the current selection and publish it only while the
 * same repo, file, request, parent and selection set are still current.
 * `begin` is merged into the loading `set` (selectFile also moves the
 * selection); `full` asks for the uncapped diff. Shared by selectFile and
 * loadFullFileDiff so their freshness guard cannot drift apart. */
async function fetchSelectedFileDiff(
  set: RepoSet,
  get: RepoGet,
  file: { path: string; source: NonNullable<RepoState["selectedFile"]>["source"] },
  begin: Partial<RepoState>,
  full?: true,
): Promise<void> {
  const { summary, selectedCommit, selectionDiff, wipSelected, inspectParentIndex, graph, rangeSwapped, selectedFile: prevSelected, fileDiff: prevDiff } = get();
  if (!summary) return;
  const { selectionView, diffWhitespace: whitespace, diffWholeFile: wholeFile } = useUi.getState();
  const { path, source } = file;
  const clearStale = prevSelected?.path !== path || prevSelected?.source !== source || (prevDiff !== null && prevDiff.path !== path);
  const repoPath = summary.path;
  // Selection identity at request time. A selection change nulls
  // `selectedFile`, but switching between two multi-selections that share a
  // file path keeps the path — so also pin the union's commit set, or a slow
  // response could publish the wrong selection's merged diff for that file.
  const selKey = selectionKey(selectionDiff);
  const parentIndex = inspectParentIndex;
  const requestId = get().fileSelectionRequestId + 1;
  // In a multi-commit selection a committed file's diff is the merged
  // ("union") diff across the whole selection, not the focus commit (GL-69);
  // in the range view it is the accumulated endpoints diff instead (#692).
  const route = commitDiffRoute({ source, wipSelected, selectedCommit, selectionDiff, graph, selectionView, rangeSwapped });
  const fresh = () => {
    const live = get();
    const ui = useUi.getState();
    if (
      live.summary?.path !== repoPath ||
      live.selectedFile?.path !== path ||
      live.selectedFile?.source !== source ||
      live.fileSelectionRequestId !== requestId ||
      live.inspectParentIndex !== parentIndex ||
      selectionKey(live.selectionDiff) !== selKey ||
      ui.diffWhitespace !== whitespace ||
      ui.diffWholeFile !== wholeFile
    ) {
      return false;
    }
    const liveRoute = commitDiffRoute({
      source,
      wipSelected: live.wipSelected,
      selectedCommit: live.selectedCommit,
      selectionDiff: live.selectionDiff,
      graph: live.graph,
      selectionView: ui.selectionView,
      rangeSwapped: live.rangeSwapped,
    });
    return sameCommitDiffRoute(route, liveRoute);
  };
  // An explicit load supersedes any background reconcile in flight — its
  // result must not publish over this fresher fetch (GL-123).
  invalidateFileDiffReconciles();
  set({ ...begin, ...(clearStale ? { fileDiff: null } : {}), fileSelectionRequestId: requestId, fileDiffFull: Boolean(full), diffLoading: true });
  try {
    const fileDiff =
      route.kind === COMMIT_DIFF_ROUTE.Commit
        ? await fetchInspectFileDiff(repoPath, route.oid, parentIndex, graph, path, full, whitespace, wholeFile)
        : await fileDiffForRoute(repoPath, path, route, full, whitespace, wholeFile);
    if (!fresh()) return;
    set({ fileDiff, diffLoading: false });
  } catch (e) {
    if (!fresh()) return;
    set({ diffLoading: false, error: String(e) });
  }
}

export function createCommitSelectionActions(
  set: RepoSet,
  get: RepoGet,
  fileHistoryGen: FileHistoryGenerations,
): Pick<
  RepoState,
  | "selectCommit"
  | "revealCommit"
  | "revealStash"
  | "returnToGraph"
  | "consumeReveal"
  | "selectCommitMulti"
  | "clearSelection"
  | "selectWip"
  | "ensureWorkingFileSelection"
  | "selectFile"
  | "reselectFile"
  | "loadFullFileDiff"
  | "clearSelectedFile"
  | "compareRange"
> {
  return {
    selectCommit: async (id) => get().selectCommitMulti(id, {}),

    revealCommit: async (id) => {
      // Picking a branch should land you on the graph at its tip: leave every
      // higher-priority route (we may be on the PRs page or inside a
      // comparison/file-history/stacked/commit-file review — HistoryWorkspace
      // must mount to scroll to the target and clear the request via
      // consumeReveal), flag the scroll target, then select it (loads its files).
      get().returnToGraph();
      set({ revealTarget: id });
      await get().selectCommit(id);
    },

    revealStash: (oid) => {
      get().returnToGraph();
      set({ revealTarget: oid });
    },

    returnToGraph: () => {
      // Order-free: each close is an independent slice; deriveCenterView falls
      // through to "history" once none of them outranks the tab. A settled
      // working selection is kept (the inspector shows it); a committed review
      // or an in-flight diff load is cleared so no stale diff survives cancel.
      fileHistoryGen.invalidate();
      set((s) => ({
        fileSelectionRequestId: s.fileSelectionRequestId + 1,
        diffLoading: false,
        compare: null,
        fileHistory: null,
        fileView: null,
        ...(s.selectedFile?.source === ChangeSource.Commit || s.diffLoading
          ? { selectedFile: null, fileDiff: null, fileDiffFull: false }
          : {}),
      }));
      useUi.getState().closeStackedReview();
      useUi.getState().setLeftTab("history");
    },

    consumeReveal: () => set((s) => (s.revealTarget === null ? s : { revealTarget: null })),

    selectCommitMulti: async (id, mods, orderedIds) => {
      const { summary, graph, changes } = get();
      // Shift-range order excludes interleaved stash nodes — a range spanning a
      // stash must not pull its oid into the commit multi-selection. The WIP row
      // sits above the newest commit while the tree is dirty, so it joins the
      // range order there and can be picked along with commits.
      const commitIds = orderedIds ?? graph?.commits.filter((c) => !c.stash).map((c) => c.id) ?? [];
      const dirty =
        changes.staged.length + changes.unstaged.length + changes.conflicted.length > 0;
      const ids = dirty ? [WIP_SELECTION_ID, ...commitIds] : commitIds;
      const previous = get().wipSelected
        ? [WIP_SELECTION_ID, ...get().selectedCommits]
        : get().selectedCommits;
      // Selecting the WIP row alone clears the anchor (it isn't an oid), so a
      // shift-extension *from* WIP would otherwise start over at the clicked
      // commit. Anchor on the sentinel instead — it is kept only while the WIP
      // row is really in the pick (see `nextAnchor`), never as a stale oid.
      const priorAnchor =
        get().selectionAnchor ?? (get().wipSelected && dirty ? WIP_SELECTION_ID : null);
      const { selected, anchor, focus } = computeSelection(
        { ids, selected: previous, anchor: priorAnchor },
        id,
        mods,
      );

      // Strip the WIP sentinel back out: `selectedCommits` stays real oids only,
      // so batch ops (cherry-pick/revert/squash) and the backend never see it.
      const wip = selected.includes(WIP_SELECTION_ID);
      const selectedCommits = selected.filter((x) => x !== WIP_SELECTION_ID);
      if (wip && selectedCommits.length === 0) {
        get().selectWip();
        return;
      }
      // Commits + uncommitted is one range ending at the working tree
      // (`workingRange`): it spans from the oldest pick's parent to the tree, so
      // unpicked commits between the endpoints are included and the inspector
      // says so. It needs the newest pick to be HEAD; a root commit or an older
      // run with newer commits above it can't express the range, so the WIP row
      // is left out and the pick stays a plain committed union.
      const plan = buildCommitBatchPlan(graph, selectedCommits);
      const workingBase = wip ? workingRange(graph, selectedCommits)?.base ?? null : null;
      const wipSelected = wip && workingBase !== null;
      // The pick can't reach the working tree (off HEAD's first-parent line, or
      // a root commit): leave the existing selection exactly as it is instead of
      // re-fetching the same union and flashing its spinner.
      if (wip && !wipSelected && selectedCommits.length === get().selectedCommits.length &&
          selectedCommits.every((oid) => get().selectedCommits.includes(oid))) {
        return;
      }
      // Clicking the WIP row focuses it; the commit-level focus (right panel,
      // Restore, single-commit file list) falls back to the newest real commit
      // in graph order — `selectedCommits` is click order for an additive pick.
      const focusCommit =
        focus === WIP_SELECTION_ID ? plan.ordered[0] ?? selectedCommits[0] ?? null : focus;
      // Once WIP leaves the pick its sentinel must leave the anchor with it, or
      // the next shift-click would range from a row that is no longer selected
      // and quietly pull the working tree back into the diff.
      const nextAnchor = anchor === WIP_SELECTION_ID && !wipSelected ? null : anchor;

      // More than one commit selected → the inspector shows a merged ("union")
      // diff across the whole selection (GL-68/GL-69): the net change per file,
      // for any selection (contiguous or not — the backend composes it). One
      // commit plus the WIP row is merged too — that's the point of including it.
      const multi = selectedCommits.length > 1 || wipSelected;
      const fileSelectionRequestId = get().fileSelectionRequestId + 1;

      set({
        fileSelectionRequestId,
        diffLoading: false,
        selectedCommit: focusCommit,
        selectedCommits,
        selectionAnchor: nextAnchor,
        wipSelected,
        rangeSwapped: false,
        fileHistory: null,
        compare: null,
        fileView: null,
        selectedFile: null,
        fileDiff: null,
        fileDiffFull: false,
        commitFiles: [],
        inspectParentIndex: 0,
        selectionDiff: multi
          ? { commits: selectedCommits, files: [], workingBase, loading: true, error: null }
          : null,
        error: null,
      });
      if (!summary) return;

      if (multi) {
        // Fetch the union behind a stale-response guard (shared with `refresh`).
        await loadSelectionUnion(set, get, summary.path, selectedCommits, workingBase);
        return;
      }

      if (!focusCommit) return;
      const repoPath = summary.path;
      const repoSession = publishedRepoSession.current();
      // Don't let a single-commit fetch publish into a newer selection or a
      // different repo (a slow reject after a repo switch must not flash a stale
      // error onto the new repo's view).
      const fresh = () =>
        repoSessionIsCurrent(get, repoPath, repoSession) &&
        get().fileSelectionRequestId === fileSelectionRequestId &&
        !get().selectionDiff &&
        get().selectedCommit === focusCommit;
      set({ diffLoading: true });
      try {
        const files = await fetchInspectFileList(repoPath, focusCommit, 0, graph);
        if (!fresh()) return;
        set({ commitFiles: files, diffLoading: false });
      } catch (e) {
        if (!fresh()) return;
        set({ diffLoading: false, error: String(e) });
      }
    },

    clearSelection: () =>
      set({
        selectedCommits: [],
        selectionAnchor: null,
        selectionDiff: null,
        wipSelected: false,
        rangeSwapped: false,
      }),

    // Select the WIP node — like selecting a commit, but it inspects the working
    // changes in the right panel instead of opening the changes/review view.
    selectWip: () =>
      set((state) => ({
        fileSelectionRequestId: state.fileSelectionRequestId + 1,
        diffLoading: false,
        wipSelected: true,
        fileHistory: null,
        compare: null,
        fileView: null,
        selectedCommit: null,
        selectedCommits: [],
        selectionAnchor: null,
        selectionDiff: null,
        rangeSwapped: false,
        selectedFile: null,
        fileDiff: null,
        fileDiffFull: false,
        commitFiles: [],
        inspectParentIndex: 0,
      })),

    ensureWorkingFileSelection: () => {
      if (get().fileView?.surface === "diff") return;
      const { changes, selectedFile } = get();
      const workingSelection = selectedFile?.source === ChangeSource.Commit ? null : selectedFile;
      if (workingSelection) {
        const currentBucket =
          workingSelection.source === ChangeSource.Unstaged ? changes.unstaged : changes.staged;
        if (currentBucket.some((file) => file.path === workingSelection.path)) return;

        // Staging/unstaging can move the selected path between buckets. Keep the
        // path but update its source so the next diff reads the correct index.
        const otherSource = workingSelection.source === ChangeSource.Unstaged ? ChangeSource.Staged : ChangeSource.Unstaged;
        const otherBucket = otherSource === ChangeSource.Unstaged ? changes.unstaged : changes.staged;
        if (otherBucket.some((file) => file.path === workingSelection.path)) {
          void get().reselectFile(workingSelection.path, otherSource);
          return;
        }
      }

      const first = changes.unstaged[0] ?? changes.staged[0];
      if (first) {
        void get().reselectFile(first.path, changes.unstaged[0] ? ChangeSource.Unstaged : ChangeSource.Staged);
      } else if (workingSelection) {
        get().clearSelectedFile();
      }
    },

    selectFile: (path, source) =>
      // Selecting a file dismisses the standalone repo-file viewer — the diff of
      // the chosen file takes over the center pane.
      fetchSelectedFileDiff(set, get, { path, source }, { selectedFile: { path, source }, fileView: null, error: null }),

    reselectFile: (path, source) =>
      // Only moves `selectedFile`: it must not close an editor behind the user.
      fetchSelectedFileDiff(set, get, { path, source }, { selectedFile: { path, source }, error: null }),

    loadFullFileDiff: async () => {
      const { selectedFile } = get();
      if (!selectedFile) return;
      await fetchSelectedFileDiff(set, get, selectedFile, {}, true);
    },

    clearSelectedFile: () =>
      set((state) => ({
        fileSelectionRequestId: state.fileSelectionRequestId + 1,
        selectedFile: null,
        fileDiff: null,
        fileDiffFull: false,
        diffLoading: false,
      })),

    compareRange: (base, head, title) => {
      useUi.getState().openRangeReview(base, head, title);
    },

  };
}
