// Runtime schemas for `commit_graph`, `search_history`, and `range_commits` —
// mirrors `git/types/graph.ts`.

import { z, type ZodType } from "zod";
import type {
  CommitNode,
  GraphEdge,
  HistorySearchPage,
  HistorySearchResult,
  RangeCommits,
  RefLabel,
  RepoGraph,
  StashRef,
} from "@/lib/api/git/types/graph";
import { assertEqual } from "./assertEqual";

const refLabelSchema = z.object({
  name: z.string(),
  kind: z.enum(["branch", "remote", "tag", "head"]),
  targetOid: z.string().nullish(),
});

const stashRefSchema = z.object({
  index: z.number(),
  message: z.string(),
});

const commitNodeSchema = z.object({
  id: z.string(),
  shortId: z.string(),
  summary: z.string(),
  body: z.string(),
  authorName: z.string(),
  authorEmail: z.string(),
  timestamp: z.number(),
  parents: z.array(z.string()),
  lane: z.number(),
  row: z.number(),
  refs: z.array(refLabelSchema),
  stash: stashRefSchema.nullish(),
});

const graphEdgeSchema = z.object({
  fromRow: z.number(),
  fromLane: z.number(),
  toRow: z.number(),
  toLane: z.number(),
  parentIndex: z.number(),
  color: z.number(),
});

export const repoGraphSchema = z.object({
  commits: z.array(commitNodeSchema),
  edges: z.array(graphEdgeSchema),
  laneCount: z.number(),
  wipLane: z.number().nullable(),
  head: z.string().nullable(),
  truncated: z.boolean(),
});

export const historySearchResultSchema = z.object({
  id: z.string(),
  shortId: z.string(),
  summary: z.string(),
  authorName: z.string(),
  authorEmail: z.string(),
  timestamp: z.number(),
});

export const rangeCommitsSchema = z.object({
  commits: z.array(historySearchResultSchema),
  truncated: z.boolean(),
});

export const historySearchPageSchema = z.object({
  results: z.array(historySearchResultSchema),
  truncated: z.boolean(),
  workTruncated: z.boolean(),
});

assertEqual<z.infer<typeof refLabelSchema>, RefLabel>(true);
assertEqual<z.infer<typeof stashRefSchema>, StashRef>(true);
assertEqual<z.infer<typeof commitNodeSchema>, CommitNode>(true);
assertEqual<z.infer<typeof graphEdgeSchema>, GraphEdge>(true);
assertEqual<z.infer<typeof repoGraphSchema>, RepoGraph>(true);
assertEqual<z.infer<typeof historySearchResultSchema>, HistorySearchResult>(true);
assertEqual<z.infer<typeof rangeCommitsSchema>, RangeCommits>(true);
assertEqual<z.infer<typeof historySearchPageSchema>, HistorySearchPage>(true);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isFiniteNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

const isValidRefKind = (v: unknown): v is RefLabel["kind"] =>
  v === "branch" || v === "remote" || v === "tag" || v === "head";

function isValidRefLabel(v: unknown): v is RefLabel {
  if (!isRecord(v)) return false;
  if (typeof v.name !== "string" || !isValidRefKind(v.kind)) return false;
  return v.targetOid === undefined || v.targetOid === null || typeof v.targetOid === "string";
}

function isValidStashRef(v: unknown): v is StashRef {
  return isRecord(v) && isFiniteNumber(v.index) && typeof v.message === "string";
}

function isValidCommitNode(v: unknown): v is CommitNode {
  if (!isRecord(v)) return false;
  if (
    typeof v.id !== "string" ||
    typeof v.shortId !== "string" ||
    typeof v.summary !== "string" ||
    typeof v.body !== "string" ||
    typeof v.authorName !== "string" ||
    typeof v.authorEmail !== "string" ||
    !isFiniteNumber(v.timestamp) ||
    !isFiniteNumber(v.lane) ||
    !isFiniteNumber(v.row)
  ) {
    return false;
  }
  if (!Array.isArray(v.parents)) return false;
  for (let i = 0; i < v.parents.length; i += 1) {
    if (typeof v.parents[i] !== "string") return false;
  }
  if (!Array.isArray(v.refs)) return false;
  for (let i = 0; i < v.refs.length; i += 1) {
    if (!isValidRefLabel(v.refs[i])) return false;
  }
  if (v.stash !== undefined && v.stash !== null && !isValidStashRef(v.stash)) {
    return false;
  }
  return true;
}

function isValidGraphEdge(v: unknown): v is GraphEdge {
  return (
    isRecord(v) &&
    isFiniteNumber(v.fromRow) &&
    isFiniteNumber(v.fromLane) &&
    isFiniteNumber(v.toRow) &&
    isFiniteNumber(v.toLane) &&
    isFiniteNumber(v.parentIndex) &&
    isFiniteNumber(v.color)
  );
}

/** Fast in-place validator for `commit_graph` payloads that avoids cloning
 * thousands of nodes/edges on the hot path; falls back to `repoGraphSchema`
 * on failure so `IpcValidationError` reports exact Zod field paths. */
function isValidRepoGraph(value: unknown): value is RepoGraph {
  if (
    !isRecord(value) ||
    !Array.isArray(value.commits) ||
    !Array.isArray(value.edges) ||
    !isFiniteNumber(value.laneCount) ||
    (value.wipLane !== null && !isFiniteNumber(value.wipLane)) ||
    (value.head !== null && typeof value.head !== "string") ||
    typeof value.truncated !== "boolean"
  ) {
    return false;
  }
  for (let i = 0; i < value.commits.length; i += 1) {
    if (!isValidCommitNode(value.commits[i])) return false;
  }
  for (let i = 0; i < value.edges.length; i += 1) {
    if (!isValidGraphEdge(value.edges[i])) return false;
  }
  return true;
}

export const repoGraphFastSchema: Pick<ZodType<RepoGraph>, "safeParse"> = {
  safeParse: (value: unknown) =>
    isValidRepoGraph(value)
      ? { success: true as const, data: value }
      : repoGraphSchema.safeParse(value),
};
