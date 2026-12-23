// Mirrors `src-tauri/src/git/types/merge_history.rs` — keep field names in sync
// (all camelCase serde).

import type { z } from "zod";
import type {
  mergeHistorySchema,
  mergeHistoryStepOutcomeSchema,
  mergeHistoryStepRequestSchema,
  mergeHistoryStepSchema,
} from "@/lib/api/schemas/mergeHistory";

export const MergeStepKind = {
  MergeCommit: "mergeCommit",
  FastForward: "fastForward",
} as const;
export type MergeStepKind = (typeof MergeStepKind)[keyof typeof MergeStepKind];

export const MergeStepStatus = {
  Active: "active",
  Undone: "undone",
} as const;
export type MergeStepStatus = (typeof MergeStepStatus)[keyof typeof MergeStepStatus];

export const MergeStepDirection = {
  Back: "back",
  Forward: "forward",
} as const;
export type MergeStepDirection = (typeof MergeStepDirection)[keyof typeof MergeStepDirection];

export const MergeStepConfirmReason = {
  DirtyWorktree: "dirtyWorktree",
  UntrackedObstructions: "untrackedObstructions",
} as const;
export type MergeStepConfirmReason =
  (typeof MergeStepConfirmReason)[keyof typeof MergeStepConfirmReason];

export type MergeHistoryStep = z.infer<typeof mergeHistoryStepSchema>;

export type MergeHistory = z.infer<typeof mergeHistorySchema>;

export type MergeHistoryStepRequest = z.infer<typeof mergeHistoryStepRequestSchema>;

export type MergeHistoryStepOutcome = z.infer<typeof mergeHistoryStepOutcomeSchema>;
