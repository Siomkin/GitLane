// Runtime schemas for local merge history reads and clean-step writes —
// mirrors `src-tauri/src/git/types/merge_history.rs`.

import { z } from "zod";
import {
  MergeStepConfirmReason,
  MergeStepDirection,
  MergeStepKind,
  MergeStepStatus,
} from "@/lib/api/git/types/mergeHistory";

export const mergeStepKindSchema = z.enum(Object.values(MergeStepKind));
export const mergeStepStatusSchema = z.enum(Object.values(MergeStepStatus));
export const mergeStepDirectionSchema = z.enum(Object.values(MergeStepDirection));
export const mergeStepConfirmReasonSchema = z.enum(Object.values(MergeStepConfirmReason));

export const mergeHistoryStepSchema = z.object({
  beforeOid: z.string(),
  afterOid: z.string(),
  beforeShort: z.string(),
  afterShort: z.string(),
  source: z.string(),
  kind: mergeStepKindSchema,
  status: mergeStepStatusSchema,
  timestamp: z.number(),
  beforeAvailable: z.boolean(),
  afterAvailable: z.boolean(),
});

export const mergeHistorySchema = z.object({
  branch: z.string().nullable(),
  headOid: z.string().nullable(),
  steps: z.array(mergeHistoryStepSchema),
  backIndex: z.number().nullable(),
  forwardIndex: z.number().nullable(),
  forwardBlockedByGc: z.boolean(),
  backRequiresConfirm: z.boolean(),
  truncated: z.boolean(),
});

export const mergeHistoryStepRequestSchema = z
  .object({
    expectedBranch: z.string(),
    expectedHeadOid: z.string(),
    targetOid: z.string(),
    direction: mergeStepDirectionSchema,
    confirmedState: z.string().min(1).optional(),
  })
  .strict();

export const mergeHistoryStepOutcomeSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("applied"), output: z.string() }),
  z.object({ status: z.literal("needsConfirmation"), reason: mergeStepConfirmReasonSchema }),
]);
