// Runtime schemas for `list_branches`, `list_reflog`, and `list_stashes` —
// mirrors `git/types/refs.ts`.

import { z } from "zod";
import type {
  BranchDeleteOutcome,
  BranchInfo,
  BranchSyncState,
  BranchSyncStatus,
  ReflogEntry,
  ReflogList,
  RemoteTagEntry,
  RemoteTagList,
  StashContextCommit,
  StashEntry,
  StashList,
} from "@/lib/api/git/types/refs";
import { assertEqual } from "./assertEqual";

const branchSyncStatusSchema = z.enum([
  "noRemote",
  "noUpstream",
  "staleUpstream",
  "unknown",
  "upToDate",
  "ahead",
  "behind",
  "diverged",
]);

const branchSyncStateSchema = z.object({
  status: branchSyncStatusSchema,
  upstream: z.string().nullable(),
  ahead: z.number(),
  behind: z.number(),
});

export const branchInfoSchema = z.object({
  name: z.string(),
  kind: z.enum(["local", "remote"]),
  target: z.string().nullable(),
  tipTime: z.number().nullish(),
  isHead: z.boolean(),
  upstream: z.string().nullable(),
  remote: z.string().nullable(),
  upstreamRemote: z.string().nullish(),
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

const stashContextCommitSchema = z.object({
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

assertEqual<z.infer<typeof branchSyncStatusSchema>, BranchSyncStatus>(true);
assertEqual<z.infer<typeof branchSyncStateSchema>, BranchSyncState>(true);
assertEqual<z.infer<typeof branchInfoSchema>, BranchInfo>(true);
assertEqual<z.infer<typeof reflogEntrySchema>, ReflogEntry>(true);
assertEqual<z.infer<typeof stashContextCommitSchema>, StashContextCommit>(true);
assertEqual<z.infer<typeof stashEntrySchema>, StashEntry>(true);
assertEqual<z.infer<typeof reflogListSchema>, ReflogList>(true);
assertEqual<z.infer<typeof stashListSchema>, StashList>(true);

export const branchDeleteOutcomeSchema = z.object({
  message: z.string(),
  warning: z.string().nullable(),
});

assertEqual<z.infer<typeof branchDeleteOutcomeSchema>, BranchDeleteOutcome>(true);

export const remoteTagEntrySchema = z.object({
  oid: z.string(),
  peeledOid: z.string().nullable(),
});

export const remoteTagListSchema = z.object({
  remote: z.string(),
  tags: z.record(z.string(), remoteTagEntrySchema),
  truncated: z.boolean(),
  pushMatchesFetch: z.boolean(),
});

assertEqual<z.infer<typeof remoteTagEntrySchema>, RemoteTagEntry>(true);
assertEqual<z.infer<typeof remoteTagListSchema>, RemoteTagList>(true);
