import { BranchKind, type BranchInfo } from "@/lib/api";
import type { PrSummary } from "@/lib/prs";

export interface PrBaseMerge {
  /** The ref that would be merged into the PR branch, e.g. `origin/main`. */
  base: string;
  baseOid: string;
  headOid: string;
}

/** The local refs behind "merge the base into this PR's branch", or null when
 * the PR branch or its base isn't here. The local branch must be at the PR's own
 * head commit: a fork's branch can share its name with an unrelated local one,
 * and an outdated local branch would report conflicts the PR already resolved.
 * The PR remote's tracking ref for the base wins over a local branch of the same
 * name, which is often behind it. */
export function prBaseMerge(
  pr: Pick<PrSummary, "branch" | "headOid" | "base">,
  branches: BranchInfo[],
  prRemote: string | null,
): PrBaseMerge | null {
  const find = (kind: BranchKind, name: string) =>
    branches.find((branch) => branch.kind === kind && branch.name === name);
  const head = find(BranchKind.Local, pr.branch);
  const base =
    (prRemote ? find(BranchKind.Remote, `${prRemote}/${pr.base}`) : undefined) ??
    find(BranchKind.Local, pr.base);
  if (!head?.target || !base?.target) return null;
  if (!pr.headOid || !head.target.startsWith(pr.headOid)) return null;
  return { base: base.name, baseOid: base.target, headOid: head.target };
}
