// Facade over the selection actions (GL-357 shape): what the workspace has
// selected, split by route into `selection/`. Commit/WIP/file selection,
// the file-history route, and the compare route each own their own module; the
// latest-start request registries they share live in `selection/generations`.

import { createCommitSelectionActions } from "./selection/commits";
import { createInspectParentActions } from "./selection/inspectFiles";
import { createCompareActions } from "./selection/compare";
import { createFileHistoryActions } from "./selection/fileHistory";
import { createSelectionViewActions } from "./selection/viewMode";
import {
  createCompareGenerations,
  createFileHistoryGenerations,
} from "./selection/generations";
import type { RepoGet, RepoSet } from "./types";

export function createRepoSelectionActions(set: RepoSet, get: RepoGet) {
  const fileHistoryGen = createFileHistoryGenerations();
  const compareGen = createCompareGenerations();
  return {
    ...createCommitSelectionActions(set, get, fileHistoryGen),
    ...createInspectParentActions(set, get),
    ...createFileHistoryActions(set, get, fileHistoryGen),
    ...createCompareActions(set, get, fileHistoryGen, compareGen),
    ...createSelectionViewActions(set, get),
  };
}
