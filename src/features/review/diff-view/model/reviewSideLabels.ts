// What the two columns of the single-file split diff show.

import type { RepoGraph } from "@/lib/api";
import { i18n } from "@/lib/i18n";
import { ChangeSource } from "@/store/repo/types";
import { COMMIT_DIFF_ROUTE, type CommitDiffRoute } from "@/store/selection";

/** One column's heading. `subtitle` is a ref or short oid. */
export type SplitSide = { title: string; subtitle?: string };

const short = (oid: string) => oid.slice(0, 7);

export const headSide = (headOid: string | null): SplitSide => ({
  title: i18n.t("review:include.head"),
  subtitle: headOid ? short(headOid) : undefined,
});

export const workingTreeSide = (): SplitSide => ({ title: i18n.t("review:include.workingTree") });

function parentSide(
  graph: Pick<RepoGraph, "commits"> | null,
  oid: string,
  inspectParentIndex: number,
): SplitSide {
  const parents = graph?.commits.find((c) => c.id === oid)?.parents;
  if (parents?.length === 0) return { title: i18n.t("review:sides.emptyTree") };
  // Same fallback as the diff itself: an unknown parent index reads the first.
  const parent = parents?.[inspectParentIndex] ?? parents?.[0];
  return { title: i18n.t("review:sides.parent"), subtitle: parent && short(parent) };
}

/** Old and new side of the open file's diff. `source` decides first: `route`
 * describes the graph selection, which says nothing about a staged or unstaged
 * file opened beside it. */
export function reviewSideLabels({
  source,
  route,
  headOid,
  graph,
  inspectParentIndex,
}: {
  source: ChangeSource | undefined;
  route: CommitDiffRoute;
  headOid: string | null;
  graph: Pick<RepoGraph, "commits"> | null;
  inspectParentIndex: number;
}): [SplitSide, SplitSide] {
  if (source === ChangeSource.Staged) return [headSide(headOid), { title: i18n.t("review:diffSide.staged") }];
  const unstaged: [SplitSide, SplitSide] = [{ title: i18n.t("review:sides.index") }, workingTreeSide()];
  if (source !== ChangeSource.Commit) return unstaged;
  switch (route.kind) {
    case COMMIT_DIFF_ROUTE.Commit:
      return [
        parentSide(graph, route.oid, inspectParentIndex),
        { title: i18n.t("review:sides.commit"), subtitle: short(route.oid) },
      ];
    case COMMIT_DIFF_ROUTE.Range:
      return [{ title: short(route.base) }, { title: short(route.head) }];
    case COMMIT_DIFF_ROUTE.Selection:
      return [
        { title: i18n.t("review:sides.beforeSelection") },
        { title: i18n.t("review:sides.commits", { count: route.commits.length }) },
      ];
    case COMMIT_DIFF_ROUTE.WorkingUnion:
      return [{ title: short(route.base) }, workingTreeSide()];
    case COMMIT_DIFF_ROUTE.Working:
      return unstaged;
  }
}
