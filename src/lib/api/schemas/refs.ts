// Runtime schemas for `list_branches`, `list_reflog`, and `list_stashes` —
// mirrors `src-tauri/src/git/types/refs.rs`.

import { z } from "zod";
import { BranchKind } from "@/lib/api/git/types/refs";

export const branchSyncStatusSchema = z.enum([
  "noRemote",
  "noUpstream",
  "staleUpstream",
  "unknown",
  "upToDate",
  "ahead",
  "behind",
  "diverged",
]);

export const branchSyncStateSchema = z.object({
  status: branchSyncStatusSchema,
  upstream: z.string().nullable(),
  ahead: z.number(),
  behind: z.number(),
});

export const branchInfoSchema = z.object({
  name: z.string(),
  kind: z.enum(Object.values(BranchKind)),
  target: z.string().nullable(),
  /** Committer time (epoch seconds) of the branch tip. Git stores no branch
   * creation time, so this stands in for "last updated" — what the navigator
   * orders branches and remotes by. `null` when the tip can't be resolved.
   * Optional here to match its siblings (`upstreamRemote`, `sync`), which are
   * also always-serialized Rust `Option`s — fixtures stay terse, and consumers
   * treat a missing value the same as `null`. */
  tipTime: z.number().nullish(),
  isHead: z.boolean(),
  upstream: z.string().nullable(),
  /** For a remote branch, the remote it belongs to (resolved by the backend
   * against the known remote list). `null` for local branches. */
  remote: z.string().nullable(),
  /** For a local branch, its configured fetch/upstream remote
   * (`branch.<name>.remote`); `.` means another branch in this repository.
   * `null` for remote branches or when unset. */
  upstreamRemote: z.string().nullish(),
  /** For a local branch, the actual push remote after Git's
   * branch.pushRemote → remote.pushDefault → branch.remote → origin
   * precedence. `null` for remote branches. */
  pushRemote: z.string().nullish(),
  sync: branchSyncStateSchema.nullish(),
});

export const reflogEntrySchema = z.object({
  oid: z.string(),
  shortOid: z.string(),
  selector: z.string(),
  shortSelector: z.string(),
  refName: z.string(),
  subject: z.string(),
  committerName: z.string(),
  committerEmail: z.string(),
  timestamp: z.number(),
});

export const stashContextCommitSchema = z.object({
  id: z.string(),
  shortId: z.string(),
  summary: z.string(),
  authorName: z.string(),
  authorEmail: z.string(),
  timestamp: z.number(),
  parents: z.array(z.string()),
});

export const stashEntrySchema = z.object({
  index: z.number(),
  message: z.string(),
  oid: z.string(),
  /** Committer time of the stash commit itself — used to slot the stash into the
   * date-ordered history where it was created (date-ordered placement). */
  timestamp: z.number(),
  baseOid: z.string().nullable(),
  baseTimestamp: z.number().nullable(),
  context: z.array(stashContextCommitSchema),
});

export const reflogListSchema = z.object({
  entries: z.array(reflogEntrySchema),
  truncated: z.boolean(),
});

export const stashListSchema = z.object({
  entries: z.array(stashEntrySchema),
  truncated: z.boolean(),
});

export const branchDeleteOutcomeSchema = z.object({
  message: z.string(),
  warning: z.string().nullable(),
});

export const remoteTagEntrySchema = z.object({
  /** Target object OID (commit OID for lightweight tags, tag object OID for annotated tags). */
  oid: z.string(),
  /** Peeled commit OID from `^{}` for annotated tags, if advertised. */
  peeledOid: z.string().nullable(),
});

export const remoteTagListSchema = z.object({
  remote: z.string(),
  tags: z.record(z.string(), remoteTagEntrySchema),
  /** True when the remote advertised more unique tags than the response cap. */
  truncated: z.boolean(),
  /** True only when the remote has a single effective push endpoint equal to its fetch endpoint. */
  pushMatchesFetch: z.boolean(),
});
