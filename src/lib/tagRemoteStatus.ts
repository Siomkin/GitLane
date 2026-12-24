// Pure classification for tag remote presence and remote-ref prefix splitting.
// No React, no store imports, no IPC.

import type { RemoteTagEntry } from "@/lib/api";
import { remoteNameForUpstream } from "./remotes/remoteAccounts";

export const TagRemoteStatus = {
  Synced: "synced",
  LocalOnly: "localOnly",
  Diverged: "diverged",
  Unknown: "unknown",
} as const;

export type TagRemoteStatus = (typeof TagRemoteStatus)[keyof typeof TagRemoteStatus];

export const RemoteTagsProbeStatus = {
  Idle: "idle",
  Loading: "loading",
  Ready: "ready",
  Error: "error",
} as const;

export type RemoteTagsProbeStatus =
  (typeof RemoteTagsProbeStatus)[keyof typeof RemoteTagsProbeStatus];

export interface RemoteTagsSnapshot {
  remote: string | null;
  status: RemoteTagsProbeStatus;
  tags: Record<string, RemoteTagEntry> | null;
  truncated: boolean;
}

/**
 * Classify a local tag's remote presence against the session snapshot for the
 * repository's default remote fetch endpoint.
 *
 * - Exact tag object OID (`refOid`) is compared against `entry.oid` when
 *   available (handles both lightweight tags and annotated tag objects).
 * - Falls back to comparing `commitOid` against `entry.peeledOid ?? entry.oid`.
 * - Error, unqueried, no-remote, or absent-in-truncated-snapshot states all
 *   classify as `unknown` so GitLane never shows false local-only or stale
 *   synced badges.
 */
export function classifyTagRemoteStatus(
  name: string,
  refOid: string | null | undefined,
  commitOid: string | null | undefined,
  snapshot: RemoteTagsSnapshot,
): TagRemoteStatus {
  if (
    snapshot.remote === null ||
    snapshot.status === RemoteTagsProbeStatus.Error ||
    snapshot.tags === null
  ) {
    return TagRemoteStatus.Unknown;
  }
  const entry = Object.prototype.hasOwnProperty.call(snapshot.tags, name)
    ? snapshot.tags[name]
    : undefined;
  if (entry) {
    if (refOid) {
      return entry.oid === refOid ? TagRemoteStatus.Synced : TagRemoteStatus.Diverged;
    }
    if (commitOid) {
      return (entry.peeledOid ?? entry.oid) === commitOid
        ? TagRemoteStatus.Synced
        : TagRemoteStatus.Diverged;
    }
    return TagRemoteStatus.Unknown;
  }
  return snapshot.truncated ? TagRemoteStatus.Unknown : TagRemoteStatus.LocalOnly;
}

/**
 * Split a remote-tracking ref name (`origin/feature/login` or
 * `team/upstream/main`) into its configured remote prefix and branch leaf,
 * matching the longest configured remote name first and falling back to the
 * first `/` when no configured remote matches.
 */
export function splitRemoteRefName(
  name: string,
  remoteNames: readonly string[],
): { remote: string | null; branch: string } {
  const remote = remoteNameForUpstream(name, [...remoteNames]);
  if (remote !== null && name.startsWith(`${remote}/`)) {
    return { remote, branch: name.slice(remote.length + 1) };
  }
  return { remote: null, branch: name };
}
