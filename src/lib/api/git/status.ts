// Working-tree status and every diff read — file, commit, range, selection, and
// comparison — plus blame and file history. Mirrors `commands/status.rs`.

import { invoke } from "@/lib/api/invoke";
import {
  binaryBlobSchema,
  compareResultSchema,
  fileBlameSchema,
  fileChangeSchema,
  fileDiffSchema,
  fileDifferencesSchema,
  fileHistoryPageSchema,
  workingChangesSchema,
} from "@/lib/api/schemas";
import { parse } from "@/lib/api/validate";
import { z } from "zod";
import type {
  BinaryBlob,
  CompareResult,
  DiffWhitespace,
  FileBlame,
  FileChange,
  FileDiff,
  FileDifferences,
  FileHistoryPage,
  WorkingChanges,
} from "./types";

export const statusApi = {
  workingChanges: async (path: string): Promise<WorkingChanges> =>
    // The schema defaults `conflicted` to [] (the long-standing defensive
    // contract, so every consumer can rely on the field) and rejects any other
    // shape drift with a clear IpcValidationError.
    parse(workingChangesSchema, await invoke("working_changes", { path }), "working_changes"),

  /** Diff for a working-tree file. `staged` true → index vs HEAD; false → worktree vs index.
   * `full` bypasses the backend line cap (for an explicit "show full diff"). */
  fileDiff: async (
    path: string,
    file: string,
    staged: boolean,
    full?: boolean,
    whitespace?: DiffWhitespace,
    wholeFile?: boolean,
  ): Promise<FileDiff> =>
    parse(
      fileDiffSchema,
      await invoke("file_diff", {
        path,
        file,
        staged,
        full: full ?? null,
        whitespace: whitespace ?? null,
        wholeFile: wholeFile ?? null,
      }),
      "file_diff",
    ),

  /** The whole staged diff as patch text, or null when it is over `maxBytes`. */
  stagedPatch: async (path: string, maxBytes: number): Promise<string | null> =>
    parse(z.string().nullable(), await invoke("staged_patch", { path, maxBytes }), "staged_patch"),

  /** A commit (`head` alone, as `git show` prints it), a range, or `base` against
   * the working tree with untracked files, as patch text; null over `maxBytes`. */
  diffPatch: async (path: string, base: string | null, head: string | null, maxBytes: number): Promise<string | null> =>
    parse(z.string().nullable(), await invoke("diff_patch", { path, base, head, maxBytes }), "diff_patch"),

  /** One working-tree file's HEAD-to-working-tree diff split into differences,
   * each with how much of it the index already holds (commit review Include view). */
  workingFileDifferences: async (
    path: string,
    file: string,
    wholeFile = false,
    whitespace?: DiffWhitespace,
  ): Promise<FileDifferences> =>
    parse(
      fileDifferencesSchema,
      await invoke("working_file_differences", {
        path,
        file,
        wholeFile,
        whitespace: whitespace ?? null,
      }),
      "working_file_differences",
    ),

  /** Changed files in a commit (vs its first parent). */
  commitFiles: async (path: string, oid: string): Promise<FileChange[]> =>
    parse(z.array(fileChangeSchema), await invoke("commit_files", { path, oid }), "commit_files"),

  /** Read a binary blob's bytes (base64) for an inline preview. Pass `oid` for a
   * committed/staged blob; pass `file` (repo-relative, `oid` omitted) to read the
   * working-tree copy — the side an unstaged diff leaves without a blob oid. */
  readBinaryBlob: async (
    path: string,
    source: { oid?: string | null; file?: string | null },
    maxBytes?: number,
  ): Promise<BinaryBlob> =>
    parse(
      binaryBlobSchema,
      await invoke("read_binary_blob", {
        path,
        oid: source.oid ?? null,
        file: source.file ?? null,
        maxBytes: maxBytes ?? null,
      }),
      "read_binary_blob",
    ),

  /** Diff for one file within a commit (vs its first parent). `full` bypasses
   * the backend line cap (for an explicit "show full diff"). */
  commitFileDiff: async (
    path: string,
    oid: string,
    file: string,
    full?: boolean,
    whitespace?: DiffWhitespace,
    wholeFile?: boolean,
  ): Promise<FileDiff> =>
    parse(
      fileDiffSchema,
      await invoke("commit_file_diff", {
        path,
        oid,
        file,
        full: full ?? null,
        whitespace: whitespace ?? null,
        wholeFile: wholeFile ?? null,
      }),
      "commit_file_diff",
    ),

  /** Changed files across a range base..head (either side accepts any
   * commit-ish: a SHA, "HEAD", a branch). */
  diffRange: async (path: string, base: string, head: string): Promise<FileChange[]> =>
    parse(
      z.array(fileChangeSchema),
      await invoke("diff_range", { path, base, head }),
      "diff_range",
    ),

  /** Diff for one file across a range base..head. `full` bypasses the backend
   * line cap (for an explicit "show full diff"). */
  diffRangeFile: async (
    path: string,
    base: string,
    head: string,
    file: string,
    full?: boolean,
    whitespace?: DiffWhitespace,
    wholeFile?: boolean,
  ): Promise<FileDiff> =>
    parse(
      fileDiffSchema,
      await invoke("diff_range_file", {
        path,
        base,
        head,
        file,
        full: full ?? null,
        whitespace: whitespace ?? null,
        wholeFile: wholeFile ?? null,
      }),
      "diff_range_file",
    ),

  /** Merged ("union") changed files across a multi-commit selection (GL-69): the
   * net change per file across `oids` (in any order), with status + counts. For
   * each file the net is computed from its state before the earliest selected
   * commit that touches it to its state after the latest one. */
  selectionDiff: async (path: string, oids: string[]): Promise<FileChange[]> =>
    parse(
      z.array(fileChangeSchema),
      await invoke("selection_diff", { path, oids }),
      "selection_diff",
    ),

  /** Merged diff for one file across a multi-commit selection (see
   * {@link selectionDiff}). `full` bypasses the backend line cap. */
  selectionDiffFile: async (
    path: string,
    oids: string[],
    file: string,
    full?: boolean,
    whitespace?: DiffWhitespace,
    wholeFile?: boolean,
  ): Promise<FileDiff> =>
    parse(
      fileDiffSchema,
      await invoke("selection_diff_file", {
        path,
        oids,
        file,
        full: full ?? null,
        whitespace: whitespace ?? null,
        wholeFile: wholeFile ?? null,
      }),
      "selection_diff_file",
    ),

  /** Bounded newest-first history for a repository-relative file path. */
  fileHistory: async (
    path: string,
    file: string,
    offset?: number,
    limit?: number,
  ): Promise<FileHistoryPage> =>
    parse(
      fileHistoryPageSchema,
      await invoke("file_history", {
        path,
        file,
        offset: offset ?? null,
        limit: limit ?? null,
      }),
      "file_history",
    ),

  /** Line-level attribution for a text file at a revision or the working tree. */
  fileBlame: async (
    path: string,
    file: string,
    revision?: string | null,
    limit?: number,
  ): Promise<FileBlame> =>
    parse(
      fileBlameSchema,
      await invoke("file_blame", {
        path,
        file,
        revision: revision ?? null,
        limit: limit ?? null,
      }),
      "file_blame",
    ),

  /** Changed files plus totals for a `base..head` comparison. `head = null`
   * compares `base` against the working tree. */
  compareRefs: async (path: string, base: string, head?: string | null): Promise<CompareResult> =>
    parse(
      compareResultSchema,
      await invoke("compare_refs", { path, base, head: head ?? null }),
      "compare_refs",
    ),

  /** Full diff for one file within a comparison (see [`compareRefs`]). */
  compareFileDiff: async (
    path: string,
    base: string,
    head: string | null,
    file: string,
    full?: boolean,
    whitespace?: DiffWhitespace,
    wholeFile?: boolean,
  ): Promise<FileDiff> =>
    parse(
      fileDiffSchema,
      await invoke("compare_file_diff", {
        path,
        base,
        head: head ?? null,
        file,
        full: full ?? null,
        whitespace: whitespace ?? null,
        wholeFile: wholeFile ?? null,
      }),
      "compare_file_diff",
    ),
};
