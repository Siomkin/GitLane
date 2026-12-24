// Facade over the repo write actions. The 60-odd actions live in focused slices
// under `writeActions/`, split the same way the Rust `git/write/` modules
// are (GL-341); this file only composes them, so `repo.ts` keeps one import
// site. Each slice declares its own `Pick<RepoState, …>`, so the composed type
// is inferred from the spread.

import { createBranchActions } from "./writeActions/branches";
import { createCheckoutActions } from "./writeActions/checkout";
import { createCommitActions } from "./writeActions/commits";
import { createFileActions } from "./writeActions/files";
import { createHistoryActions } from "./writeActions/history";
import { createMergeHistoryActions } from "./writeActions/mergeHistory";
import { createPatchActions } from "./writeActions/patches";
import { createRemoteActions } from "./writeActions/remotes";
import { createStagingActions } from "./writeActions/staging";
import { createStashActions } from "./writeActions/stashes";
import { createTagActions } from "./writeActions/tags";
import { createWorktreeActions } from "./writeActions/worktrees";
import type { RepoGet, RepoSet } from "./types";

export function createRepoWriteActions(set: RepoSet, get: RepoGet) {
  return {
    ...createCheckoutActions(set, get),
    ...createBranchActions(set, get),
    ...createHistoryActions(get),
    ...createMergeHistoryActions(get),
    ...createTagActions(set, get),
    ...createPatchActions(get),
    ...createStashActions(get),
    ...createWorktreeActions(set, get),
    ...createStagingActions(set, get),
    ...createFileActions(get),
    ...createCommitActions(set, get),
    ...createRemoteActions(set, get),
  };
}
