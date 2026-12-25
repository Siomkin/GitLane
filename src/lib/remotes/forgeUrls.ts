// Best-effort browser URLs for refs on a forge. Path shapes
// differ per forge; an unknown/unset forge falls back to the repo root so a
// "View on <forge>" affordance always lands somewhere sensible (or is hidden
// entirely when there's no web URL at all).

import { ForgeKind, type RemoteInfo, type RepoForge } from "@/lib/api";
import { FORGE_NAMES } from "./forgeHelp";
import { effectiveRemoteInfo } from "./remoteForge";
import { forgeKindForRemoteProvider } from "./remotes";

type WebForge = Pick<RepoForge, "kind" | "forge" | "webUrl">;

/** The forge page of one named remote, or null when it has none. `RepoForge`
 * describes the repo's default remote (or the first recognised one), so a link
 * about any particular remote must come from here instead. */
export function forgeOfRemote(remotes: readonly RemoteInfo[], name: string | null): WebForge | null {
  const remote = remotes.find((r) => r.name === name);
  if (!remote?.webUrl) return null;
  const kind = forgeKindForRemoteProvider(effectiveRemoteInfo(remote).provider);
  return { kind, forge: kind && FORGE_NAMES[kind].label, webUrl: remote.webUrl };
}

/** Browser URL for `branch` on `forge`, or null when the forge has no web URL. */
export function branchWebUrl(forge: WebForge | null | undefined, branch: string): string | null {
  const base = forge?.webUrl;
  if (!base) return null;
  const root = base.replace(/\/+$/, "");
  // Preserve `/` in hierarchical branch names (feature/x) while escaping the
  // rest of each segment.
  const ref = branch.split("/").map(encodeURIComponent).join("/");
  switch (forge?.kind) {
    case ForgeKind.GitHub:
    case ForgeKind.CursorOrigin:
      return `${root}/tree/${ref}`;
    case ForgeKind.Gitea:
    case ForgeKind.Forgejo:
      return `${root}/src/branch/${ref}`;
    case ForgeKind.GitLab:
      return `${root}/-/tree/${ref}`;
    case ForgeKind.Bitbucket:
      return `${root}/branch/${ref}`;
    case ForgeKind.AzureDevOps:
      return `${root}?version=GB${ref}`;
    default:
      return root;
  }
}

/** Browser URL for commit `sha` on `forge`, or null when the forge has no web
 * URL. The caller gates this on the commit being reachable from a remote ref —
 * an unpushed commit's link would 404. */
export function commitWebUrl(forge: RepoForge | null | undefined, sha: string): string | null {
  const base = forge?.webUrl;
  if (!base) return null;
  const root = base.replace(/\/+$/, "");
  switch (forge?.kind) {
    case ForgeKind.GitLab:
      return `${root}/-/commit/${sha}`;
    case ForgeKind.Bitbucket:
      return `${root}/commits/${sha}`;
    case ForgeKind.GitHub:
    case ForgeKind.Gitea:
    case ForgeKind.Forgejo:
    case ForgeKind.AzureDevOps:
    case ForgeKind.CursorOrigin:
      return `${root}/commit/${sha}`;
    default:
      return root;
  }
}
