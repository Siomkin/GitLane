// The GitHub/PR shapes that cross IPC. Serde renames every Rust field to
// camelCase, so these mirror `git/types/` and `git/forge/` field for field.

import type { z } from "zod";
import type { ForgeCapabilities } from "@/lib/api/git/types/repo";
import type {
  checksSchema,
  forgeServerLoginSchema,
  githubAccountSchema,
  githubSignInResultSchema,
  mergeableSchema,
  prAuthorSchema,
  prCheckSchema,
  prCommentSchema,
  prCommitListSchema,
  prCommitSchema,
  prLabelSchema,
  prReviewSchema,
  prReviewerCandidateSchema,
  prStackEntrySchema,
  prStackMembershipSchema,
  prStackSchema,
  pullRequestDetailSchema,
  pullRequestMergeOutcomeSchema,
  pullRequestSummarySchema,
  reviewStateRawSchema,
  reviewThreadListSchema,
  reviewThreadSchema,
} from "@/lib/api/schemas/github";

export type GithubAuthProvider = GithubAccount["provider"];

/** Result of an in-app `gh auth login --web` sign-in (GL-106). No token. */
export type GithubSignInResult = z.infer<typeof githubSignInResultSchema>;

export type GithubAccount = z.infer<typeof githubAccountSchema>;

/** Whether the forge CLI where the repo runs (`gh`/`glab`) is usable and
 * logged in for its remote's host. For a repository opened over SSH this
 * describes the server. Non-secret. */
export type ForgeServerLogin = z.infer<typeof forgeServerLoginSchema>;

export interface GithubAccountRef {
  provider: GithubAuthProvider;
  host: string;
  accountId: string;
  login: string;
}

export type PrAuthor = z.infer<typeof prAuthorSchema>;

export type PrCheck = z.infer<typeof prCheckSchema>;

/** Raw forge state value. Non-exhaustive: the backend passes a state it does
 * not recognise (e.g. Cursor Origin's `QUEUED`) through verbatim. */
export type PrStateRaw = "OPEN" | "MERGED" | "CLOSED" | (string & {});

export type PullRequestSummary = z.infer<typeof pullRequestSummarySchema>;

export type PrComment = z.infer<typeof prCommentSchema>;

/** A commit included in a PR, sourced from GitHub (the authoritative set). */
export type PrCommit = z.infer<typeof prCommitSchema>;

export type PrCommitList = z.infer<typeof prCommitListSchema>;

/** One layer of a stacked pull request. `position` is GitHub's 1-based index
 * counted from the trunk, so position 1 targets the stack's base branch. */
export type PrStackEntry = z.infer<typeof prStackEntrySchema>;

/** GitHub's `StatusState`; "" when the repo runs no checks. */
export type ChecksState = z.infer<typeof checksSchema>;

/** One pull request's place in a stack, for the PR list badge.
 *
 * The list needs this for every row at once, which the per-PR `PrStack` read
 * can't provide — it only covers a PR whose detail is open. */
export type PrStackMembership = z.infer<typeof prStackMembershipSchema>;

/** The stack a pull request belongs to.
 *
 * `number` comes from the **same sequence as issues and pull requests** — stack
 * 307 and PR 307 are unrelated objects — so it is never rendered as a bare
 * `#307`.
 *
 * `size` is GitHub's own total and may exceed `entries.length` if a stack
 * outgrows the backend's page size; compare the two rather than assuming
 * `entries` is complete. */
export type PrStack = z.infer<typeof prStackSchema>;

/** Everything a new pull request is opened with. One object rather than
 * positional arguments — the backend threads it through service, trait, and
 * three providers, so a new field widens one shape instead of six signatures. */
export interface PrCreateInput {
  /** Repository verified by the dialog before publishing the PR head. */
  prRepositoryId?: string;
  base: string;
  head: string;
  title: string;
  body: string;
  draft: boolean;
  /** Provider logins to request review from. Empty when the provider has no
   * reviewer support, or the user picked none. */
  reviewers: string[];
}

/** Someone who can be asked to review in this repository. */
export type PrReviewerCandidate = z.infer<typeof prReviewerCandidateSchema>;

/** An inline review thread (file/line-anchored comments + resolve state). */
export type ReviewThread = z.infer<typeof reviewThreadSchema>;

export type ReviewThreadList = z.infer<typeof reviewThreadListSchema>;

/** gh mergeability verdict; "" when unresolved. */
export type Mergeable = z.infer<typeof mergeableSchema>;

export type PrLabel = z.infer<typeof prLabelSchema>;

/** Raw gh review verdict. */
export type ReviewStateRaw = z.infer<typeof reviewStateRawSchema>;

export type PrReview = z.infer<typeof prReviewSchema>;

/** Outcome of a merge that succeeded (GL-345). `undeletedBranch` names the head
 * branch when its deletion was requested and it still exists afterwards — the
 * backend verifies the ref rather than parsing the CLI's output, and reports
 * nothing when it cannot tell, so this is never a false alarm. */
export type PullRequestMergeOutcome = z.infer<typeof pullRequestMergeOutcomeSchema>;

export type PullRequestDetail = z.infer<typeof pullRequestDetailSchema>;

/** Merge strategy passed to `gh pr merge`. */
export type MergeMethod = ForgeCapabilities["mergeMethods"][number];
/** Lifecycle transition passed to `gh pr {close,reopen,ready}`. */
export type PrStateAction = ForgeCapabilities["stateActions"][number];
