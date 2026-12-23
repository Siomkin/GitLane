// Runtime schemas for `file_diff` (and the commit/range/selection/compare
// variants) and `read_binary_blob` — mirrors `src-tauri/src/git/types/diff.rs`.

import { z } from "zod";
import { fileStatusSchema } from "./status";

export const diffLineSchema = z.object({
  kind: z.enum(["ctx", "add", "del"]),
  oldNo: z.number().nullable(),
  newNo: z.number().nullable(),
  content: z.string(),
});

export const diffHunkSchema = z.object({
  header: z.string(),
  lines: z.array(diffLineSchema),
});

export const fileDiffSchema = z.object({
  path: z.string(),
  status: fileStatusSchema,
  add: z.number(),
  del: z.number(),
  binary: z.boolean(),
  hunks: z.array(diffHunkSchema),
  /** True when the backend capped the diff at the line limit; the UI offers a
   * "show full diff" that re-fetches with `full: true`. */
  truncated: z.boolean(),
  /** Byte size of the old / new side of a **binary** change, so the UI can show
   * "old → new (±delta)" instead of "+0 −0". Absent when that side doesn't exist
   * (added has no old, deleted no new) or for text diffs. */
  oldSize: z.number().optional(),
  newSize: z.number().optional(),
  /** Blob oids for each side of the change, passed to
   * {@link gitApi.readBinaryBlob} to fetch content for a preview (image bytes,
   * markdown source). Absent when the side doesn't exist or libgit2 left no
   * oid. The working-tree side of an unstaged diff is unreliable by oid (a
   * computed hash that need not exist in the ODB, or absent) — read that side
   * from disk by `path` instead. */
  oldOid: z.string().optional(),
  newOid: z.string().optional(),
  /** Owning commit when the diff came from a per-commit patch (`gh pr diff`
   * emits one message per commit): full oid + subject line. Absent for
   * libgit2/status diffs. The PR Diff tab groups same-commit files under one
   * header. */
  commitOid: z.string().optional(),
  commitSubject: z.string().optional(),
  /** True when an active ignore-whitespace filter suppressed all hunks of a
   * non-binary text change whose underlying contents actually differ (distinct
   * from metadata-only changes such as `chmod +x` or a pure rename). */
  whitespaceOnly: z.boolean().optional(),
  /** True when the diff was rendered with full-file context rather than 3-line
   * hunks. Absent/false when a whole-file request fell back to 3-line hunks
   * because the file exceeded the 20,000-line cap. */
  wholeFile: z.boolean().optional(),
  /** Total line count of the new-side text file (when within the inline read
   * cap), enabling trailing context expansion after the final hunk. */
  newLineCount: z.number().optional(),
});

export const binaryBlobSchema = z.object({
  base64: z.string().optional(),
  size: z.number(),
  truncated: z.boolean(),
});
