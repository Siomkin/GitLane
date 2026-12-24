// Tag writes. Deleting and pushing reach the remote, so they take the shared
// net context rather than owning their own transport rules.

import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import { defaultRemoteName } from "@/lib/remotes/remoteAccounts";
import type { RepoGet, RepoSet, RepoState } from "@/store/repo/types";
import {
  recordRemoteTagDeleted,
  recordRemoteTagPushed,
  remoteEndpointSignature,
} from "@/store/repo/tagRemoteStatus";
import { authFor, trackNet } from "./net";
import { withActiveRefWrite } from "./refWritePending";
import { ownerIsCurrent, refreshIfCurrent, requireHeadOid, runOp, toastOutcome } from "./shared";

export function createTagActions(
  set: RepoSet,
  get: RepoGet,
): Pick<RepoState, "createTagAt" | "createAnnotatedTagAt" | "deleteTag" | "pushTag"> {
  // The default remote — tags land there when no remote is picked.
  const defaultRemote = () => defaultRemoteName(get().remotes);
  return {
    createTagAt: (name, sha) =>
      runOp(get, async (summary) => {
        await api.createTag(summary.path, name, sha ?? requireHeadOid(summary, "createTag"));
        return t("errors:tags.created", { name });
      }),

    createAnnotatedTagAt: (name, message, sha) =>
      runOp(get, async (summary) => {
        await api.createAnnotatedTag(
          summary.path,
          name,
          message,
          sha ?? requireHeadOid(summary, "createTag"),
        );
        return t("errors:tags.created", { name });
      }),

    deleteTag: (name, expectedOid, alsoRemote = false, remoteName) =>
      withActiveRefWrite(set, get, [{ name, kind: "tag" }], () => runOp(get, async (summary, owner) => {
        // Remote first: if the remote rejects (auth, protected tag) the local
        // ref survives, so the user retries from an unchanged state instead of
        // a half-deleted one that fetch would resurrect anyway. A never-pushed
        // tag is fine — the backend treats "remote ref does not exist" as the
        // desired end state.
        if (alsoRemote) {
          const remote = remoteName ?? defaultRemote();
          const endpoint = remoteEndpointSignature(get().remotes, remote);
          const auth = authFor(remote);
          await trackNet(set, get, () =>
            api.deleteRemoteTag(summary.path, name, expectedOid, remote, auth),
          );
          if (ownerIsCurrent(get, owner)) {
            recordRemoteTagDeleted(set, get, remote, name, endpoint);
          }
          try {
            await api.deleteTag(summary.path, name, expectedOid);
          } catch (e) {
            // The remote has already changed but runOp only refreshes on
            // success — re-sync quietly so the UI reflects whatever state the
            // failed local half left, then name the half-applied state and the
            // remaining step instead of a bare local-delete error.
            await refreshIfCurrent(get, owner, { prs: false, quiet: true });
            const reason = e instanceof Error ? e.message : String(e);
            throw new Error(
              t("errors:tags.deletedRemoteLocalFailed", { name, remote, reason }),
            );
          }
          return t("errors:tags.deletedBoth", { name, remote });
        }
        await api.deleteTag(summary.path, name, expectedOid);
        return t("errors:tags.deleted", { name });
      })),

    pushTag: (name, remote) =>
      withActiveRefWrite(set, get, [{ name, kind: "tag" }], () => runOp(get, async (summary, owner) => {
        const target = remote ?? defaultRemote();
        const endpoint = remoteEndpointSignature(get().remotes, target);
        const auth = authFor(target);
        await trackNet(set, get, () => api.pushTag(summary.path, name, target, auth));
        if (ownerIsCurrent(get, owner)) {
          recordRemoteTagPushed(set, get, target, name, endpoint);
        }
        return toastOutcome(t("errors:tags.pushed", { name, remote: target }));
      })),
  };
}
