// Runtime schemas for the Files browser reads/writes, file history, blame, and
// the range comparison — mirrors `src-tauri/src/git/types/files.rs`.

import { z } from "zod";
import { fileChangeSchema, fileStatusSchema } from "./status";

export const repoFilesSchema = z.object({
  paths: z.array(z.string()),
  truncated: z.boolean(),
});

export const repoFileContentSchema = z.object({
  text: z.string().optional(),
  size: z.number(),
  truncated: z.boolean(),
  binary: z.boolean(),
  /** Opaque lease for the exact repo/worktree/path, leaf identity, and raw bytes
   * represented by `text`. Omitted for truncated, binary, or lossy/non-UTF-8
   * reads, which are display-only. */
  expectedState: z.string().optional(),
});

export const repoFileWriteResultSchema = z.object({
  size: z.number(),
  expectedState: z.string(),
});

export const fileHistoryEntrySchema = z.object({
  oid: z.string(),
  shortOid: z.string(),
  subject: z.string(),
  body: z.string(),
  authorName: z.string(),
  authorEmail: z.string(),
  timestamp: z.number(),
  status: fileStatusSchema,
  path: z.string(),
  add: z.number(),
  del: z.number(),
  previousPath: z.string().nullable(),
});

export const fileHistoryPageSchema = z.object({
  entries: z.array(fileHistoryEntrySchema),
  nextOffset: z.number(),
  hasMore: z.boolean(),
  truncated: z.boolean(),
});

export const blameLineSchema = z.object({
  lineNo: z.number(),
  content: z.string(),
  oid: z.string(),
  shortOid: z.string(),
  subject: z.string(),
  authorName: z.string(),
  authorEmail: z.string(),
  timestamp: z.number(),
  originalPath: z.string(),
  originalLine: z.number(),
});

export const fileBlameSchema = z.object({
  path: z.string(),
  revision: z.string().nullable(),
  binary: z.boolean(),
  truncated: z.boolean(),
  lines: z.array(blameLineSchema),
});

export const compareResultSchema = z.object({
  files: z.array(fileChangeSchema),
  add: z.number(),
  del: z.number(),
  ahead: z.number(),
  behind: z.number(),
});

export const directoryEntrySchema = z.object({
  name: z.string(),
  /** The folder holds a `.git`, so it can be opened as a repository. */
  isRepo: z.boolean(),
  /** False when the folder can't be listed (permissions). */
  readable: z.boolean(),
});
