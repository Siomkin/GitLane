// Unified diffs + binary blobs — mirrors `src-tauri/src/git/types/diff.rs`.

import type { z } from "zod";
import type {
  binaryBlobSchema,
  diffHunkSchema,
  diffLineSchema,
  fileDiffSchema,
} from "@/lib/api/schemas/diff";

export { DiffWhitespace } from "@/lib/ui";

export type DiffLine = z.infer<typeof diffLineSchema>;

export type DiffHunk = z.infer<typeof diffHunkSchema>;

export type FileDiff = z.infer<typeof fileDiffSchema>;

/** Raw bytes of one blob / working-tree file for an inline preview (see Rust
 * `BinaryBlob`). `base64` is absent when the content exceeded the preview cap
 * (then `truncated` is true and only `size` is meaningful). */
export type BinaryBlob = z.infer<typeof binaryBlobSchema>;
