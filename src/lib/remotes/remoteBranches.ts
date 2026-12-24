import { BranchKind, type BranchInfo } from "@/lib/api";

/** The branch a remote-tracking ref names, using its own recorded remote rather
 * than splitting on the first slash (a remote may contain one). A local branch
 * has no prefix to strip, so this is identity for those. */
export function shortName(branch: Pick<BranchInfo, "name" | "remote">): string {
  const prefix = branch.remote ? `${branch.remote}/` : "";
  return prefix && branch.name.startsWith(prefix) ? branch.name.slice(prefix.length) : branch.name;
}

export interface RemoteCheckoutCandidate {
  remote: string;
  branch: string;
}

/** Resolve a remote-tracking ref to the same-name local checkout. The backend
 * creates the local branch when missing (tracking if a configured remote's
 * fetch refspecs map the ref, non-tracking otherwise), or safely fast-forwards
 * an existing local branch before checking it out. */
export function remoteTrackingCheckoutCandidate(
  branchName: string,
  branches: Pick<BranchInfo, "kind" | "name" | "remote">[],
): RemoteCheckoutCandidate | null {
  const info = branches.find((branch) => branch.kind === BranchKind.Remote && branch.name === branchName);
  if (!info) return null;
  const remote = info.remote ?? null;
  if (remote) {
    if (!branchName.startsWith(`${remote}/`)) return null;
    const branch = branchName.slice(remote.length + 1);
    if (!branch) return null;
    return { remote, branch };
  }
  // Unconfigured remote-tracking refs (e.g. `git-svn`) have `remote === null`
  // so remote-delete and forge-link policies stay disabled; fall back to the
  // first `/` (or single-segment ref with empty remote) for local checkout.
  const slash = branchName.indexOf("/");
  if (slash === -1) {
    return branchName ? { remote: "", branch: branchName } : null;
  }
  const fallbackRemote = branchName.slice(0, slash);
  const fallbackBranch = branchName.slice(slash + 1);
  if (!fallbackRemote || !fallbackBranch) return null;
  return { remote: fallbackRemote, branch: fallbackBranch };
}
