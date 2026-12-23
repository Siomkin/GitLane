// Single-file reads, history, blame, and range compare — mirrors
// `src-tauri/src/git/types/files.rs`.

import type { z } from "zod";
import type {
  blameLineSchema,
  compareResultSchema,
  directoryEntrySchema,
  fileBlameSchema,
  fileHistoryEntrySchema,
  fileHistoryPageSchema,
  repoFileContentSchema,
  repoFileWriteResultSchema,
  repoFilesSchema,
} from "@/lib/api/schemas/files";

/** The bounded repository file listing behind the Files browser. `paths` is
 * repo-relative and sorted; `truncated` means the worktree holds more paths
 * than the listing cap, so the tree shown is a prefix of the real one. */
export type RepoFiles = z.infer<typeof repoFilesSchema>;

/** One worktree file's text for the read-only file viewer. Binary and
 * oversized files come back as flags (`text` absent / `truncated`). */
export type RepoFileContent = z.infer<typeof repoFileContentSchema>;

export type RepoFileWriteResult = z.infer<typeof repoFileWriteResultSchema>;

export type FileHistoryEntry = z.infer<typeof fileHistoryEntrySchema>;

export type FileHistoryPage = z.infer<typeof fileHistoryPageSchema>;

export type BlameLine = z.infer<typeof blameLineSchema>;

export type FileBlame = z.infer<typeof fileBlameSchema>;

export type CompareResult = z.infer<typeof compareResultSchema>;

/** One sub-folder in a directory listing (Rust `DirectoryEntry`): the remote
 * open dialog's folder browser (remote-ssh-repos). */
export type DirectoryEntry = z.infer<typeof directoryEntrySchema>;
