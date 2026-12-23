// Commit-graph layout + history search — mirrors `src-tauri/src/git/types/graph.rs`.

import type { z } from "zod";
import type {
  commitNodeSchema,
  graphEdgeSchema,
  historySearchPageSchema,
  historySearchResultSchema,
  rangeCommitsSchema,
  refLabelSchema,
  repoGraphSchema,
  stashRefSchema,
} from "@/lib/api/schemas/graph";

/** Kind of ref a graph label carries, emitted by the backend. Compare against
 * `RefKind.Tag` rather than a bare `"tag"` literal so a typo fails to compile.
 * Keep in sync with the Rust side across the IPC boundary. */
export const RefKind = {
  Branch: "branch",
  Remote: "remote",
  Tag: "tag",
  Head: "head",
} as const;
export type RefKind = (typeof RefKind)[keyof typeof RefKind];

export type RefLabel = z.infer<typeof refLabelSchema>;

/** Marks a graph node that is an in-window stash rather than a commit (see the
 * Rust `StashRef`). The node's single parent is the stash base; the frontend
 * paints it as the amber `stash@{index}` marker with a dashed edge to the base. */
export type StashRef = z.infer<typeof stashRefSchema>;

export type CommitNode = z.infer<typeof commitNodeSchema>;

export type GraphEdge = z.infer<typeof graphEdgeSchema>;

export type RepoGraph = z.infer<typeof repoGraphSchema>;

export interface HistorySearchQuery {
  messagePattern?: string;
  author?: string;
  path?: string;
  revision?: string;
  changedPattern?: string;
  occurrenceText?: string;
  /** Inclusive committer-date bounds, epoch seconds (git log --since/--until). */
  sinceTimestamp?: number;
  untilTimestamp?: number;
  limit?: number;
}

export type HistorySearchResult = z.infer<typeof historySearchResultSchema>;

/** The commits `base..head` would carry, newest first. `truncated` is set when
 * the backend's range cap cut the walk short. */
export type RangeCommits = z.infer<typeof rangeCommitsSchema>;

export type HistorySearchPage = z.infer<typeof historySearchPageSchema>;
