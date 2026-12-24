import { useTranslation } from "react-i18next";
import { RefKind, type RefLabel } from "@/lib/api";
import { CheckoutBusyError, pendingMatchesLabel } from "@/lib/checkoutPending";
import { remoteTrackingCheckoutCandidate } from "@/lib/remotes/remoteBranches";
import { splitRemoteRefName, TagRemoteStatus } from "@/lib/tagRemoteStatus";
import { useRepo } from "@/store/repo";
import { CloudIcon, CloudOffIcon, WarningIcon } from "@/components/ui/icons";
import { InlineSpinner } from "@/components/ui/Loading";
import { useUi, MenuKind } from "@/store/ui";
import { branchRefDragProps } from "@/hooks/branchRefDragProps";
import { useBranchWorktree } from "./useBranchWorktree";
import { useTagRemoteStatus } from "./useTagRemoteStatus";
import { refPillModel } from "./refPillModel";
import { PillGlyph } from "./PillGlyph";
import { WorktreeDirtyDot } from "./WorktreeDirtyDot";
import { useRefPending } from "./useRefPending";

/** A repeat double-click on the pill already being checked out is dropped
 * silently, since its own spinner answers it. A request for another ref while
 * one runs says which checkout is still running. */
const toastCheckoutError = (label: RefLabel) => (err: unknown) => {
  if (err instanceof CheckoutBusyError && pendingMatchesLabel(err.running, label, () => false)) return;
  useUi.getState().showToast(err, "error");
};

export function RefPill({ refLabel, current, targetSha }: { refLabel: RefLabel; current: boolean; targetSha: string }) {
  useTranslation("graph");
  const openMenu = useUi((s) => s.openMenu);
  const checkoutBranch = useRepo((state) => state.checkoutBranch);
  const checkoutRemoteBranch = useRepo((state) => state.checkoutRemoteBranch);
  const checkoutDetached = useRepo((state) => state.checkoutDetached);
  const worktree = useBranchWorktree(refLabel.name, refLabel.kind === RefKind.Branch && !current);
  const isTag = refLabel.kind === RefKind.Tag;
  const isRemote = refLabel.kind === RefKind.Remote;
  const tagRemoteState = useTagRemoteStatus(refLabel.name, refLabel.targetOid, targetSha, isTag && !current);
  const remoteKey = useRepo((s) => (isRemote ? s.remotes.map((r) => r.name).join("\0") : ""));
  const model = refPillModel(
    refLabel,
    current,
    worktree?.name ?? null,
    worktree?.dirty ?? false,
    tagRemoteState.status,
    tagRemoteState.remote,
  );
  const name = refLabel.name;
  const remoteSplit = isRemote
    ? splitRemoteRefName(name, remoteKey ? remoteKey.split("\0") : [])
    : null;
  const pending = useRefPending([refLabel]);
  // The pill is nested in a droppable commit row, so stop drag events bubbling.
  const dndProps = branchRefDragProps(
    name,
    model.dragKind
      ? {
          draggable: true,
          kind: model.dragKind,
          stopPropagation: true,
        }
      : { draggable: false, stopPropagation: true },
  );

  return (
    <span
      {...dndProps}
      data-branch-current={current ? "true" : undefined}
      className={model.className}
      title={model.title ?? name}
      aria-busy={pending || undefined}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        if (!model.dragKind) return;
        e.stopPropagation();
        if (refLabel.kind === RefKind.Remote) {
          const remoteCheckout = remoteTrackingCheckoutCandidate(name, useRepo.getState().branches);
          if (remoteCheckout) {
            void checkoutRemoteBranch(remoteCheckout.remote, remoteCheckout.branch).catch(toastCheckoutError(refLabel));
            return;
          }
          void checkoutDetached(`refs/remotes/${name}`, { ref: name, kind: "remote", label: name }).catch(
            toastCheckoutError(refLabel),
          );
          return;
        }
        void checkoutBranch(name).catch(toastCheckoutError(refLabel));
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (refLabel.kind === RefKind.Tag) {
          openMenu({ kind: MenuKind.Tag, state: {
            x: e.clientX,
            y: e.clientY,
            name,
            sha: targetSha,
            // Old fixtures/backends may omit the new field. Falling back to
            // the peeled commit is fail-closed for annotated tags: the backend
            // CAS refuses it rather than deleting an unseen tag object.
            refOid: refLabel.targetOid ?? targetSha,
          } });
          return;
        }
        if (!model.dragKind) return;
        openMenu({ kind: MenuKind.Context, state: { x: e.clientX, y: e.clientY, branch: name, isCurrent: current } });
      }}
    >
      {pending ? <InlineSpinner className="h-3 w-3 shrink-0" /> : <PillGlyph icon={model.icon} />}
      <span className="min-w-0 truncate">
        {remoteSplit?.remote ? (
          <>
            <span className="text-[color:var(--pill-remote-prefix)]">{remoteSplit.remote}/</span>
            {remoteSplit.branch}
          </>
        ) : (
          name
        )}
      </span>
      {model.tagStatus === TagRemoteStatus.Synced && (
        <CloudIcon
          strokeWidth={1.8}
          data-tag-status="synced"
          className="h-2.5 w-2.5 shrink-0 opacity-80"
        />
      )}
      {model.tagStatus === TagRemoteStatus.LocalOnly && (
        <CloudOffIcon
          strokeWidth={1.8}
          data-tag-status="localOnly"
          className="h-2.5 w-2.5 shrink-0 opacity-75"
        />
      )}
      {model.tagStatus === TagRemoteStatus.Diverged && (
        <WarningIcon
          strokeWidth={1.8}
          data-tag-status="diverged"
          className="h-2.5 w-2.5 shrink-0 text-amber-600 dark:text-amber-400"
        />
      )}
      {model.dirty && <WorktreeDirtyDot />}
    </span>
  );
}
