import type { RemoteInfo, RepoGraph } from "@/lib/api";
import { commitWebUrl, forgeOfRemote } from "@/lib/remotes/forgeUrls";
import { defaultRemote, remoteNameForUpstream } from "@/lib/remotes/remoteAccounts";
import { isCommitReachableFromRemote } from "@/store/selection";

export interface CommitContextMenuPolicyInput {
  sha: string;
  shortSha: string;
  graph: RepoGraph | null;
  remotes: readonly RemoteInfo[];
  /** The current branch (`summary.headBranch`), or null when detached. */
  headBranch: string | null;
  /** The single selected commit, used for the "Compare with…" row. */
  selectedCommit: string | null;
}

export interface CommitContextMenuPolicy {
  /** The commit's subject line; falls back to the short sha when the commit
   * isn't in the loaded graph (no standalone commit-detail command exists). */
  subject: string;
  /** The commit body, empty when unknown. */
  body: string;
  /** Reword is offered only for the local-only HEAD (any-commit reword is
   * deferred to the history-rewrite ticket). */
  canRewordHead: boolean;
  /** Browser URL for this commit — non-null only when the commit is reachable
   * from a ref of a remote on a recognised forge (elsewhere the link would 404).
   * The default remote wins when several have it. Drives the "View on <forge>" row. */
  forgeCommitUrl: string | null;
  /** Human forge label for the "View on <forge>" row (e.g. "GitHub"). */
  forgeName: string | null;
  /** Another selected commit to compare against, or null. */
  otherSelected: string | null;
}

/** Pure eligibility policy for the single-commit context menu, mirroring
 * `deriveBranchContextMenuPolicy`. Keeps the menu component declarative and the
 * gating (local-only reword, forge-link visibility) unit-testable. */
export function deriveCommitContextMenuPolicy({
  sha,
  shortSha,
  graph,
  remotes,
  headBranch,
  selectedCommit,
}: CommitContextMenuPolicyInput): CommitContextMenuPolicy {
  const commit = graph?.commits.find((c) => c.id === sha && !c.stash);
  const subject = commit?.summary ?? shortSha;
  const body = commit?.body ?? "";

  const reachable = isCommitReachableFromRemote(graph, sha);
  const canRewordHead = !!headBranch && !!commit && graph?.head === sha && !reachable;

  // Only a *recognised* forge yields a real commit URL. An unknown host reports
  // `kind: null` (often still with a `webUrl`), for which `commitWebUrl` would
  // fall back to the repo root — a wrong link, so skip that remote.
  const names = remotes.map((r) => r.name);
  const preferred = defaultRemote(remotes)?.name;
  const forge = [...names]
    .sort((a, b) => Number(b === preferred) - Number(a === preferred))
    .filter((name) => isCommitReachableFromRemote(graph, sha, (ref) => remoteNameForUpstream(ref, names) === name))
    .map((name) => forgeOfRemote(remotes, name))
    .find((candidate) => candidate?.kind != null);
  const forgeCommitUrl = commitWebUrl(forge, sha);
  const forgeName = forgeCommitUrl ? (forge?.forge ?? null) : null;

  const otherSelected = selectedCommit && selectedCommit !== sha ? selectedCommit : null;

  return { subject, body, canRewordHead, forgeCommitUrl, forgeName, otherSelected };
}
