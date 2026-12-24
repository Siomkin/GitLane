// Tab-strip, session, and recents actions for the repo store (GL-158 split out
// of lifecycleActions.ts): closing/reordering tabs, restoring the last
// session, and keeping tab labels + the recents list truthful. Opening a repo
// (loadRepo and the missing-repo recovery entry points) stays in
// lifecycleActions.ts; these actions delegate to it via `get()`.
//
// The bodies live in focused modules under `tab/`; this file is the facade
// that composes them into one action slice.

import { createCloseRepoAction } from "./tab/closeRepo";
import { createOpenExternalPathsAction } from "./tab/openLaunchPaths";
import { createRecentsActions } from "./tab/recents";
import { createRestoreSessionAction } from "./tab/restoreSession";
import { createTabStripActions } from "./tab/tabStrip";
import { type RepoGet, type RepoSet, type RepoState } from "./types";

export function createRepoTabActions(
  set: RepoSet,
  get: RepoGet,
): Pick<
  RepoState,
  | "closeRepo"
  | "setTabOrder"
  | "restoreSession"
  | "openExternalPaths"
  | "refreshTabInfo"
  | "refreshRecents"
  | "clearRecents"
  | "removeRecent"
> {
  return {
    ...createCloseRepoAction(set, get),
    ...createTabStripActions(set, get),
    ...createRestoreSessionAction(set, get),
    ...createOpenExternalPathsAction(set, get),
    ...createRecentsActions(set, get),
  };
}
