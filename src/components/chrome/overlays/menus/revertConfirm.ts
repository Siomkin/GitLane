import { localized } from "@/lib/i18n";
import type { ConfirmRequest } from "@/store/ui";

interface RevertConfirmBase {
  /** Branch the revert commits land on (or "HEAD" when detached). */
  branch: string;
  requestConfirm: (request: ConfirmRequest) => void;
  proceed: () => void;
}

/** One commit names its short oid; a batch names how many — never both. */
type RevertConfirmRequest = RevertConfirmBase & ({ shortSha: string } | { count: number });

/** Revert writes commits — it isn't a view change — and it sits one row away
 * from Cherry-pick and Reset in the same menus, so a mis-aimed click used to
 * commit straight to the checked-out branch. Confirm first, naming both the
 * target commit(s) and the branch the new commits land on. Not danger-toned:
 * revert adds history rather than destroying it, unlike reset or a delete. */
export function confirmRevert(request: RevertConfirmRequest): void {
  request.requestConfirm(
    "count" in request
      ? {
          title: localized("navigation:menus.revertConfirm.manyTitle", { count: request.count }),
          message: localized("navigation:menus.revertConfirm.manyMessage", {
            count: request.count,
            branch: request.branch,
          }),
          confirmLabel: localized("navigation:menus.revertConfirm.confirmLabel"),
          onConfirm: request.proceed,
        }
      : {
          title: localized("navigation:menus.revertConfirm.singleTitle", { shortSha: request.shortSha }),
          message: localized("navigation:menus.revertConfirm.singleMessage", {
            branch: request.branch,
            shortSha: request.shortSha,
          }),
          confirmLabel: localized("navigation:menus.revertConfirm.confirmLabel"),
          onConfirm: request.proceed,
        },
  );
}
