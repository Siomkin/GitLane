// Runtime schemas for local merge history reads and clean-step writes —
// mirrors `git/types/mergeHistory.ts`.

import { z } from "zod";
import type {
  MergeHistory,
  MergeHistoryStep,
  MergeHistoryStepOutcome,
  MergeHistoryStepRequest,
} from "@/lib/api/git/types/mergeHistory";
import { assertEqual } from "./assertEqual";

export const mergeStepKindSchema = z.enum(["mergeCommit", "fastForward"]);
export const mergeStepStatusSchema = z.enum(["active", "undone"]);
export const mergeStepDirectionSchema = z.enum(["back", "forward"]);
export const mergeStepConfirmReasonSchema = z.enum(["dirtyWorktree", "untrackedObstructions"]);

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

assertEqual<z.infer<typeof mergeHistoryStepSchema>, MergeHistoryStep>(true);
assertEqual<z.infer<typeof mergeHistorySchema>, MergeHistory>(true);
assertEqual<z.infer<typeof mergeHistoryStepRequestSchema>, MergeHistoryStepRequest>(true);
assertEqual<z.infer<typeof mergeHistoryStepOutcomeSchema>, MergeHistoryStepOutcome>(true);
