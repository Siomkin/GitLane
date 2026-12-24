// Central app state. Keeps the open repo, its graph + branches, and the
// current selection. Async actions call the Rust layer via `api`.

import { create } from "zustand";
import { storeLinks } from "./links";
import { createRepoConflictActions } from "./repo/conflictActions";
import { createRepoFilesActions } from "./repo/filesActions";
import { createRepoLifecycleActions } from "./repo/lifecycleActions";
import { createRepoRefreshActions } from "./repo/refreshActions";
import { createRepoRemoteActions } from "./repo/remoteActions";
import { createRepoSelectionActions } from "./repo/selectionActions";
import { createRepoTabActions } from "./repo/tabActions";
import {
  createInitialRepoData,
  initialSessionRestorePhase,
  type RepoState,
} from "./repo/types";
import { readLastPath, readOpenPaths, readRecents, readTabInfo } from "./repo/session";
import { isTauri } from "@/lib/platform";
import { pruneTabInfo } from "@/lib/tabs";
import { createRepoWriteActions } from "./repo/writeActions";
import { refreshRemoteTags } from "./repo/tagRemoteStatus";

export type {
  ActiveOperationKind,
  ChangeSource,
  MissingRepoState,
  OperationFile,
  OperationState,
  RemoteConfigUpdate,
  RepoState,
  SessionRestorePhase,
  SelectedFile,
  WorktreeRebaseTarget,
} from "./repo/types";
export {
  GRAPH_PAGE_SIZE,
  INITIAL_GRAPH_LIMIT,
  SESSION_RESTORE_PHASE,
  isRestoringShell,
} from "./repo/types";

export const useRepo = create<RepoState>((set, get) => {
  const openPaths = readOpenPaths();
  const lastPath = readLastPath();

  return {
    // Tab info restores pruned to the restored tabs so closed paths never linger.
    ...createInitialRepoData(
      openPaths,
      readRecents(),
      pruneTabInfo(readTabInfo(), openPaths),
      initialSessionRestorePhase(openPaths, lastPath, isTauri),
    ),
    ...createRepoLifecycleActions(set, get),
    ...createRepoTabActions(set, get),
    ...createRepoRefreshActions(set, get),
    ...createRepoSelectionActions(set, get),
    ...createRepoFilesActions(set, get),
    ...createRepoWriteActions(set, get),
    ...createRepoRemoteActions(set, get),
    ...createRepoConflictActions(set, get),
    refreshRemoteTags: (opts) => refreshRemoteTags(set, get, opts),
    clearError: () => set({ error: null }),
  };
});

// Stores below `repo` reach it only through these late-bound links (links.ts).
storeLinks.openRepo = () => useRepo.getState();
storeLinks.refreshRepo = (opts) => useRepo.getState().refresh(opts);
storeLinks.listRemotes = () => useRepo.getState().listRemotes();
