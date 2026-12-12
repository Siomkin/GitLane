// Unified diffs + binary blobs — mirrors `src-tauri/src/git/types/diff.rs`.

import type { FileStatus } from "./status";

export { DiffWhitespace } from "@/lib/ui";

export interface DiffLine {
  kind: "ctx" | "add" | "del";
  oldNo: number | null;
  newNo: number | null;
  content: string;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  status: FileStatus;
  add: number;
  del: number;
  binary: boolean;
  hunks: DiffHunk[];
  /** True when the backend capped the diff at the line limit; the UI offers a
   * "show full diff" that re-fetches with `full: true`. */
  truncated: boolean;
  /** Byte size of the old / new side of a **binary** change, so the UI can show
   * "old → new (±delta)" instead of "+0 −0". Absent when that side doesn't exist
   * (added has no old, deleted no new) or for text diffs. */
  oldSize?: number;
  newSize?: number;
  /** Blob oids for each side of the change, passed to
   * {@link gitApi.readBinaryBlob} to fetch content for a preview (image bytes,
   * markdown source). Absent when the side doesn't exist or libgit2 left no
   * oid. The working-tree side of an unstaged diff is unreliable by oid (zero
   * for binary; a computed hash that need not exist in the ODB for text) —
   * read that side from disk by `path` instead. */
  oldOid?: string;
  newOid?: string;
  /** Owning commit when the diff came from a per-commit patch (`gh pr diff`
   * emits one message per commit): full oid + subject line. Absent for
   * libgit2/status diffs. The PR Diff tab groups same-commit files under one
   * header. */
  commitOid?: string;
  commitSubject?: string;
  /** True when an active ignore-whitespace filter suppressed all hunks of a
   * non-binary text change whose underlying contents actually differ (distinct
   * from metadata-only changes such as `chmod +x` or a pure rename). */
  whitespaceOnly?: boolean;
  /** True when the diff was rendered with full-file context rather than 3-line
   * hunks. Absent/false when a whole-file request fell back to 3-line hunks
   * because the file exceeded the 20,000-line cap. */
  wholeFile?: boolean;
  /** Total line count of the new-side text file (when within the inline read
   * cap), enabling trailing context expansion after the final hunk. */
  newLineCount?: number;
}

/** Raw bytes of one blob / working-tree file for an inline preview (see Rust
 * `BinaryBlob`). `base64` is absent when the content exceeded the preview cap
 * (then `truncated` is true and only `size` is meaningful). */
export interface BinaryBlob {
  base64?: string;
  size: number;
  truncated: boolean;
}
