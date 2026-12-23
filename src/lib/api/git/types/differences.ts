// Per-difference inclusion for the commit review workspace — mirrors
// `src-tauri/src/git/types/differences.rs`.

import type { z } from "zod";
import type {
  applyLineRangeRequestSchema,
  diffLineRangeSchema,
  differenceSchema,
  fileDifferencesSchema,
} from "@/lib/api/schemas/differences";

/** A contiguous run of lines inside one hunk of the staged or unstaged diff,
 * starting at `lineStart` and guarded by the lines the UI displayed. */
export type DiffLineRange = z.infer<typeof diffLineRangeSchema>;

/** `apply_line_range` / `revert_line_range`: one atomic patch over several
 * ranges of one file; `staged` picks the staged diff (unstage). */
export type ApplyLineRangeRequest = z.infer<typeof applyLineRangeRequestSchema>;

/** How much of one HEAD-to-working-tree difference the index already holds. */
export type Inclusion = Difference["inclusion"];

/** One block of changed lines in {@link FileDifferences.diff}. `stage` ranges
 * include it (and are what a revert restores when it is excluded); `unstage`
 * ranges exclude it. */
export type Difference = z.infer<typeof differenceSchema>;

/** One file's HEAD-to-working-tree diff split into differences. `differences`
 * is empty when the file can only be included as a whole. */
export type FileDifferences = z.infer<typeof fileDifferencesSchema>;
