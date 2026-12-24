// PR detail header action cluster (right side of the meta row): the forge
// link, then the state actions — Reopen / Ready (PrLifecycleControls), the
// Merge split-button (PrMergeMenu), and secondary actions in a "..." overflow
// menu (PrMoreMenu). Write actions are gated by a confirm dialog and toast
// gh's result. Split per surface in GL-187; this file stays the public
// composer that derives the provider capabilities.

import { useTranslation } from "react-i18next";
import { prCapabilities } from "@/lib/remotes/forgeHelp";
import { PR_STATE, type PrSummary } from "@/lib/prs";
import { useRepo } from "@/store/repo";
import { useRemotePrWriter } from "@/hooks/useServerLogin";
import { PrLifecycleControls } from "./PrLifecycleControls";
import { PrMergeMenu } from "./PrMergeMenu";
import { PrMoreMenu } from "./PrMoreMenu";
import { PrForgeIcon, useOpenPrOnForge } from "@/features/pull-requests/prForgeOpen";
import { utilBtn } from "./prActionStyles";

/** The full right-side action cluster for the PR detail header. Every flag is
 * read from the forge's declared capabilities: a forge without rebase-merge
 * gets the basic merge menu, and only forges that declare state actions show
 * close/reopen/ready. A null forge is the GitHub default the PR surface renders
 * under before detection resolves. */
export const PrHeaderActions = ({ pr }: { pr: PrSummary }) => {
  const { t } = useTranslation("pulls");
  const forge = useRepo((s) => s.forge);
  const { open: openOnForge, forgeName } = useOpenPrOnForge(pr);
  const caps = prCapabilities(forge);
  const basicMerge = !caps?.mergeMethods.includes("rebase");
  const canManageState = (caps?.stateActions.length ?? 0) > 0;
  // Reopen (closed) / Ready (open draft) only — merged and an unrecognised
  // forge state get no lifecycle action.
  // Over SSH every write runs as the server's own login: name it up front, and
  // offer no write until the server is signed in (remote/ssh-repos).
  const writer = useRemotePrWriter();
  const writable = !writer || writer.login !== null;
  const hasStateActions =
    writable && (pr.state === PR_STATE.Open || pr.state === PR_STATE.Closed) && canManageState;

  return (
    <div className="ml-auto flex flex-none items-center gap-2">
      {writer && <span className="max-w-56 truncate text-[11.5px] text-neutral-400">{writer.label}</span>}
      <button type="button"
        title={t("actions.openOnForge", { forge: forgeName })}
        aria-label={t("actions.openOnForge", { forge: forgeName })}
        onClick={openOnForge}
        className={utilBtn}
      >
        <PrForgeIcon kind={forge?.kind} className="h-4 w-4" />
      </button>
      {hasStateActions && <span data-testid="pr-state-actions-divider" className="mx-0.5 h-5 w-px bg-black/10 dark:bg-white/10" />}
      {hasStateActions && <PrLifecycleControls pr={pr} />}
      {writable && pr.state === "open" && !pr.draft && (
        <PrMergeMenu pr={pr} basic={basicMerge} allowDeleteBranch={caps?.deleteBranch === true} />
      )}
      <PrMoreMenu pr={pr} canClose={canManageState && writable} />
    </div>
  );
};
