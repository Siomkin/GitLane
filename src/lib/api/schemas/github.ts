// Runtime schemas for the GitHub / pull-request responses — the
// types in `github/types.ts` are inferred from these.

import { z } from "zod";
import type { PrStateRaw } from "@/lib/api/github/types";

export const prAuthorSchema = z.object({
  login: z.string(),
  name: z.string(),
});

export const mergeableSchema = z.enum(["MERGEABLE", "CONFLICTING", "UNKNOWN", ""]);

// Any string: an unrecognised forge state passes through verbatim (Rust
// `PrState::Other`) and the view model shows it as-is instead of failing the read.
const prStateRawSchema = z.custom<PrStateRaw>((v) => typeof v === "string", {
  message: "expected a pull-request state string",
});

export const prCommentSchema = z.object({
  author: prAuthorSchema,
  body: z.string(),
  createdAt: z.string(), // ISO-8601
});

export const prCommitSchema = z.object({
  /** Full commit SHA. */
  oid: z.string(),
  /** First line of the commit message. */
  headline: z.string(),
  authoredDate: z.string(), // ISO-8601
  /** Display name; falls back to login, then "" when GitHub has no author. */
  authorName: z.string(),
  /** GitHub login; "" when unknown. */
  authorLogin: z.string(),
  /** GitHub's own `signature.isValid` — never inferred. `false` for unsigned
   * commits and for the fast-path `gh pr view` list until the paginated commit
   * read replaces it. */
  verified: z.boolean(),
});

export const prCommitListSchema = z.object({
  commits: z.array(prCommitSchema),
  truncated: z.boolean(),
});

export const checksSchema = z.enum(["SUCCESS", "PENDING", "EXPECTED", "FAILURE", "ERROR", ""]);

export const prStackEntrySchema = z.object({
  position: z.number(),
  number: z.number(),
  title: z.string(),
  // Lenient: the caller treats a
  // failed stack read as "not stacked", so one malformed (non-string) state would
  // make the whole card silently vanish. Degrading a single field is the smaller lie.
  state: prStateRawSchema.catch("OPEN"),
  isDraft: z.boolean(),
  headRef: z.string(),
  /** Conflicts only — NOT whether this layer can merge. See `checks`. */
  mergeable: mergeableSchema.catch("UNKNOWN"),
  /** Head commit's `statusCheckRollup` — what GitHub's own stack card renders
   * Ready/Not-ready from. Deliberately not `mergeStateStatus`, which reports
   * BLOCKED for anything the base ruleset still wants (an approving review,
   * say) that GitHub's stack UI does not gate on. `""` when the repo runs no
   * checks, which means "nothing failing". */
  // Non-exhaustive on purpose: GitHub can add a state, and an unrecognised one
  // must not fail the whole stack read. It degrades to "", which the view model
  // reads as "nothing failing".
  checks: checksSchema.catch(""),
});

export const prStackMembershipSchema = z.object({
  prNumber: z.number(),
  stackNumber: z.number(),
  /** 1-based from the trunk, matching `PrStackEntry.position`. */
  position: z.number(),
  size: z.number(),
});

export const prStackSchema = z.object({
  number: z.number(),
  size: z.number(),
  baseRef: z.string(),
  /** The viewed PR's own position within `entries`. */
  position: z.number(),
  /** Bottom-to-top: `entries[0]` is position 1, the layer targeting `baseRef`. */
  entries: z.array(prStackEntrySchema),
});

export const reviewStateRawSchema = z.enum([
  "APPROVED",
  "CHANGES_REQUESTED",
  "COMMENTED",
  "DISMISSED",
  "PENDING",
]);

export const prReviewSchema = z.object({
  author: prAuthorSchema,
  // The Rust side documents `state` as the raw, non-exhaustive gh value. A
  // state this build doesn't know degrades to the neutral COMMENTED (matching
  // `lowerReviewState`'s fallback) instead of failing the whole PR detail.
  state: reviewStateRawSchema.catch("COMMENTED"),
});

export const prLabelSchema = z.object({
  name: z.string(),
  /** 6-hex RGB without the leading `#`. */
  color: z.string(),
});

export const pullRequestSummarySchema = z.object({
  number: z.number(),
  title: z.string(),
  state: prStateRawSchema,
  headRef: z.string(),
  /** Head commit as the forge reports it: abbreviated on Bitbucket, "" when unknown. */
  headOid: z.string(),
  baseRef: z.string(),
  author: prAuthorSchema,
  createdAt: z.string(), // ISO-8601
  /** ISO-8601 time of the last activity, reviews and comments included; "" when unknown. */
  updatedAt: z.string(),
  additions: z.number(),
  deletions: z.number(),
  changedFiles: z.number(),
  isDraft: z.boolean(),
  url: z.string(),
  /** Mergeability verdict ("UNKNOWN" until GitHub computes it). */
  mergeable: mergeableSchema,
});

export const pullRequestDetailSchema = pullRequestSummarySchema.extend({
  body: z.string(),
  comments: z.number(),
  files: z.array(z.string()),
  commentList: z.array(prCommentSchema),
  /** Requested reviewers still pending. */
  reviewers: z.array(prAuthorSchema),
  /** Submitted reviews (deduped to latest-per-author in the view model). */
  reviews: z.array(prReviewSchema),
  assignees: z.array(prAuthorSchema),
  labels: z.array(prLabelSchema),
  milestone: z.string().nullable(),
  /** Commits in GitHub's order (oldest → newest). */
  commits: z.array(prCommitSchema),
});

export const pullRequestMergeOutcomeSchema = z.object({
  undeletedBranch: z.string().nullable(),
});

export const prReviewerCandidateSchema = z.object({
  login: z.string(),
  /** Display name when the provider gives one, else the login. */
  name: z.string(),
  avatarUrl: z.string().nullable(),
});

export const githubAccountSchema = z.object({
  provider: z.enum(["gh", "native"]),
  host: z.string(),
  accountId: z.string(),
  login: z.string(),
  username: z.string(),
  name: z.string(),
  email: z.string(),
  id: z.number(),
  active: z.boolean(),
  /** False when `gh auth status` reported the credentials as broken (revoked/
   * expired token, or the check timed out) — surfaced as "needs re-auth". */
  healthy: z.boolean(),
  /** Failure detail when `healthy` is false; empty otherwise. */
  healthError: z.string(),
});

export const githubSignInResultSchema = z.object({
  host: z.string(),
  login: z.string(),
});

export const forgeServerLoginSchema = z.object({
  /** `"gh"` or `"glab"`; null when the remote's forge has no CLI path. */
  provider: z.enum(["gh", "glab"]).nullable(),
  host: z.string().nullable(),
  installed: z.boolean(),
  supported: z.boolean(),
  /** Minimum CLI version, set when the CLI is missing or too old. */
  requiredVersion: z.string().nullable(),
  /** The login the CLI acts as for `host`; null when not logged in. */
  login: z.string().nullable(),
});

export const prCheckSchema = z.object({
  name: z.string(),
  // The Rust side normalizes gh's rollup values into these four buckets today,
  // but a newer backend may grow a fifth. Degrade an unknown bucket to the
  // neutral "pending" instead of failing the whole Checks tab (GL-112).
  state: z.enum(["pass", "fail", "pending", "skipped"]).catch("pending"),
});

export const reviewThreadSchema = z.object({
  /** GraphQL node id — used to resolve/unresolve. */
  id: z.string(),
  path: z.string(),
  line: z.number().nullable(),
  isResolved: z.boolean(),
  isOutdated: z.boolean(),
  /** True when the thread holds more comments than the backend's per-thread
   * fetch cap — the list below is incomplete and the UI should say so. */
  commentsTruncated: z.boolean(),
  /** Provider-supplied unified-diff fragment, or null when omitted. */
  diffHunk: z.string().nullable(),
  comments: z.array(prCommentSchema),
});

export const reviewThreadListSchema = z.object({
  threads: z.array(reviewThreadSchema),
  truncated: z.boolean(),
});
