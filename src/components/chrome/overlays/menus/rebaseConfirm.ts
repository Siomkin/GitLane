import { localized } from "@/lib/i18n";
import type { ConfirmRequest } from "@/store/ui";

interface RebaseConfirmRequest {
  /** Branch/revision that will be replayed. */
  source: string;
  /** Chip kind for `source` (defaults to `"ref"` for branches; `"commit"` for detached HEAD). */
  sourceKind?: "ref" | "commit";
  /** User-facing target label (branch name or short commit oid). */
  onto: string;
  /** Whether Git must switch the worktree to `source` first. */
  needsCheckout: boolean;
  /** Owning worktree name when rebasing inside another worktree (omits checkout step). */
  worktreeName?: string;
  /** Render the worktree icon even when rebasing the active detached worktree. */
  isWorktree?: boolean;
  requestConfirm: (request: ConfirmRequest) => void;
  proceed: () => void;
}

/** Rebase always gets an exact source/target confirmation. Besides making a
 * history rewrite explicit, this keeps a stale or mistaken graph drop from
 * silently replaying the right branch onto the wrong target. The backend then
 * carries the same source and target through one git process. */
export function confirmRebase(request: RebaseConfirmRequest): void {
  const sourceKind = request.sourceKind ?? "ref";
  const needsCheckout = request.worktreeName || request.isWorktree ? false : request.needsCheckout;
  const facts: NonNullable<ConfirmRequest["facts"]> = request.worktreeName
    ? [
        { label: localized("navigation:menus.rebaseConfirm.factWorktree"), value: request.worktreeName, kind: "worktree" },
        { label: localized("navigation:menus.rebaseConfirm.factReplayFrom"), value: request.source, kind: sourceKind },
        { label: localized("navigation:menus.rebaseConfirm.factOnto"), value: request.onto, kind: "ref" },
      ]
    : needsCheckout
      ? [
          { label: localized("navigation:menus.rebaseConfirm.factStepCheckout"), value: request.source, kind: sourceKind },
          { label: localized("navigation:menus.rebaseConfirm.factStepReplayOnto"), value: request.onto, kind: "ref" },
        ]
      : [
          { label: localized("navigation:menus.rebaseConfirm.factReplayFrom"), value: request.source, kind: sourceKind },
          { label: localized("navigation:menus.rebaseConfirm.factOnto"), value: request.onto, kind: "ref" },
        ];
  request.requestConfirm({
    // Refs stay out of the title and button: long branch names have no spaces
    // to wrap at. The facts name both, and which one git checks out.
    title: localized("navigation:menus.rebaseConfirm.title"),
    message: localized("navigation:menus.rebaseConfirm.message"),
    icon: request.worktreeName || request.isWorktree ? "worktree" : "branch",
    facts,
    confirmLabel: needsCheckout
      ? localized("navigation:menus.rebaseConfirm.checkoutAndRebase")
      : localized("navigation:menus.rebaseConfirm.rebase"),
    onConfirm: request.proceed,
  });
}
