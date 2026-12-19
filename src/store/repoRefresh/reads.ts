// Parallel read batch for a full repository refresh, kept out of
// `repoRefreshActions.ts` so the refresh orchestrator stays comfortably under
// the file-size ceiling.

import { api } from "@/lib/api";
import { settleRead } from "./sectionFailures";

export function fetchFullRefreshReads(repoPath: string, graphLimit: number) {
  return Promise.all([
    settleRead(api.commitGraph(repoPath, graphLimit)),
    settleRead(api.listBranches(repoPath)),
    settleRead(api.listWorktrees(repoPath)),
    settleRead(api.listStashes(repoPath)),
    settleRead(api.workingChanges(repoPath)),
    settleRead(api.repoForge(repoPath)),
    settleRead(api.listRemotes(repoPath)),
    settleRead(api.operationStatus(repoPath)),
    settleRead(api.listMergeHistory(repoPath)),
  ]);
}
