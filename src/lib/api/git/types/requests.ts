// Request objects for the multi-field write commands. Mirrors
// `src-tauri/src/git/types/requests.rs`. Optional expectations are absent
// fields — the same meaning as the old positional `null`.

import type { z } from "zod";
import type {
  applyLineRequestSchema,
  commitRequestSchema,
  resetToRequestSchema,
  squashBranchRequestSchema,
  squashCommitsRequestSchema,
  squashRangeRequestSchema,
} from "@/lib/api/schemas/requests";

export type CommitRequest = z.infer<typeof commitRequestSchema>;

export type SquashCommitsRequest = z.infer<typeof squashCommitsRequestSchema>;

export type SquashRangeRequest = z.infer<typeof squashRangeRequestSchema>;

export type SquashBranchRequest = z.infer<typeof squashBranchRequestSchema>;

export type ApplyLineRequest = z.infer<typeof applyLineRequestSchema>;

/** Mirrors Rust `ResetMode`; `preview_reset` and `reset_to` both reject any other word. */
export type ResetMode = ResetToRequest["mode"];

export type ResetToRequest = z.infer<typeof resetToRequestSchema>;
