// Runtime schemas for `working_file_differences` and the strict line-range
// request — mirrors `src-tauri/src/git/types/differences.rs`.

import { z } from "zod";
import { diffLineSchema, fileDiffSchema } from "./diff";

export const diffLineRangeSchema = z.object({
  hunkIndex: z.number(),
  lineStart: z.number(),
  expected: z.array(diffLineSchema),
});

export const differenceSchema = z.object({
  hunkIndex: z.number(),
  lineStart: z.number(),
  lineEnd: z.number(),
  inclusion: z.enum(["included", "excluded", "partial"]),
  stage: z.array(diffLineRangeSchema),
  unstage: z.array(diffLineRangeSchema),
});

export const fileDifferencesSchema = z.object({
  diff: fileDiffSchema,
  differences: z.array(differenceSchema),
  /** True when `diff` shows the whole file as one hunk; false for 3-line-context
   * hunks, including a whole-file request for a file too long to show whole. */
  wholeFile: z.boolean(),
});

/** Strict, like every request schema: a misspelled guard must fail, not drop. */
export const applyLineRangeRequestSchema = z
  .object({
    file: z.string(),
    staged: z.boolean(),
    ranges: z.array(diffLineRangeSchema.strict()),
  })
  .strict();
