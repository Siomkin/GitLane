// Pure derivations for the toolbar (GL-182): branch trigger label, the
// current-branch PR badge match, transport-auth visibility, and the PR-forge
// gate for badge polling. Framework-free — `useActionBarModel` calls these
// per render (they are cheap); tests drive them directly.

import { headStateOf, type RemoteInfo, type RepoSummary } from "@/lib/api";
import { i18n } from "@/lib/i18n";
import { defaultRemote } from "@/lib/remotes/remoteAccounts";
import { detectRemoteUrl } from "@/lib/remotes/remotes";
import type { PrSummary } from "@/lib/prs";

/** The branch trigger's label: detached SHA, unborn placeholder, or the branch. */
export function currentBranchLabel(summary: RepoSummary | null): string {
  const head = headStateOf(summary);
  switch (head.kind) {
    case "detached":
      return i18n.t("chrome:actionBar.detachedAt", { oid: head.oid.slice(0, 7) || "?" });
    case "unborn":
      return i18n.t("chrome:actionBar.noCommitsYet");
    case "branch":
      return head.branch;
    case "none":
      return i18n.t("chrome:actionBar.noBranch");
  }
}

/** Open PR whose head is the checked-out branch — surfaced as a clickable
 * badge. An unborn branch has no pushed commits, so it can't own a PR even if
 * one happens to share its name (e.g. the default `main`); skip the match. */
export function findOpenPr(
  summary: RepoSummary | null,
  pullRequests: PrSummary[],
): PrSummary | undefined {
  const head = headStateOf(summary);
  if (head.kind !== "branch") return undefined;
  return pullRequests.find((pr) => pr.state === "open" && pr.branch === head.branch);
}

/** Match the Remotes settings card: only explicit SSH remotes or HTTPS
 * usernames count as visible transport auth. A bare HTTPS URL may still work
 * through a helper, but GitLane cannot prove that from the URL alone. */
export function transportConfigured(remotes: RemoteInfo[]): boolean {
  const remote = defaultRemote(remotes);
  if (!remote) return false;
  const auth = detectRemoteUrl(remote.pushUrl || remote.fetchUrl);
  return Boolean(auth?.ssh || auth?.user);
}

