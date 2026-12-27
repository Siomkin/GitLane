import { useTranslation } from "react-i18next";
import { useCenterView } from "@/hooks/useCenterView";
import { useIsRemoteRepo } from "@/hooks/useIsRemoteRepo";
import { remotePullRequestsUnavailable } from "@/lib/remotes/forgeHelp";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { isNavSidebarDocked } from "@/store/centerView";
import { useUi } from "@/store/ui";
import {
  BranchIcon,
  ClockIcon,
  FetchIcon,
  PullIcon,
  PullRequestIcon,
  PushIcon,
  StashIcon,
  TerminalIcon,
} from "@/components/ui/icons";
import { SegTab } from "./SegTab";
import { ToolbarAction } from "./ToolbarAction";
import { Separator } from "./Separator";
import { WorktreeIndicator } from "./WorktreeIndicator";
import { PrChecksIndicator } from "./PrChecksIndicator";
import { ProviderIndicator } from "./provider-indicator";
import { RemoteHostIndicator } from "./RemoteHostIndicator";
import { MergeHistoryControls, useMergeHistoryActions } from "./merge-history";
import { useShortcuts } from "@/components/chrome/useShortcuts";
import { useActionBarModel } from "./useActionBarModel";

/** The toolbar: History/PRs tab toggle, the "Checked out" branch trigger, the
 * current-branch PR badge, the provider indicator, and the network/worktree
 * actions. All state and commands come from `useActionBarModel` (GL-182) — this
 * component owns only render structure. */
export const ActionBar = () => {
  const { t } = useTranslation("chrome");
  const m = useActionBarModel();
  const mergeHistoryActions = useMergeHistoryActions();
  const remote = useIsRemoteRepo();
  const navPinned = useUi((state) => state.navPinned);
  const focusNavSearch = useUi((state) => state.focusNavSearch);
  const centerView = useCenterView();
  // App-wide keyboard shortcuts (GL-346) — mounted here so they reuse the same
  // commands the buttons call, including `runPush`'s publish-prompt flow.
  useShortcuts(m, mergeHistoryActions);
  const {
    summary,
    forge,
    loading,
    busy,
    fetchBlocked,
    showPulls,
    workCount,
    prCount,
    currentBranch,
    currentSync,
    openPr,
    providerState,
    navOpen,
  } = m;
  // Over SSH, PRs run as the server's gh/glab login — except for forges that
  // need this computer (remote/ssh-repos).
  const remotePrsOff = remote ? remotePullRequestsUnavailable(forge) : null;
  const sidebarDocked = isNavSidebarDocked(centerView, navPinned);

  return (
    <div className="relative z-40 flex-none">
      <div className="flex h-12 -translate-y-px items-center gap-2 px-3.5">
        <div className="flex h-8 flex-none items-center rounded-lg bg-black/[0.06] p-0.5 text-[13px] dark:bg-white/[0.06]">
          <SegTab
            active={!showPulls}
            onClick={() => m.selectTab("history")}
            icon={<ClockIcon className="h-3.5 w-3.5" />}
            label={t("actionBar.commits")}
            badge={workCount > 0 ? workCount : undefined}
            badgeTone="accent"
          />
          <SegTab
            active={showPulls}
            onClick={() => m.selectTab("pulls")}
            icon={<PullRequestIcon className="h-3.5 w-3.5" />}
            label={t("actionBar.prs")}
            badge={prCount > 0 ? prCount : undefined}
            badgeTone="purple"
            disabled={!!remotePrsOff}
            title={remotePrsOff ?? undefined}
          />
        </div>

        <button
          type="button"
          data-nav-trigger=""
          onClick={sidebarDocked ? focusNavSearch : m.toggleNav}
          aria-haspopup="dialog"
          aria-expanded={navOpen}
          title={t(
            sidebarDocked ? "actionBar.branchTriggerPinnedTitle" : "actionBar.branchTriggerTitle",
            { syncTitle: currentSync.title },
          )}
          className="flex h-8 max-w-[320px] items-center gap-2 rounded-lg border border-black/10 bg-white/40 px-3 hover:bg-white/70 dark:border-white/10 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
        >
          <BranchIcon className="h-4 w-4 shrink-0 text-[color:var(--accent)]" />
          <span className="truncate text-[14px] font-medium text-neutral-800 dark:text-neutral-100">
            {currentBranch}
          </span>
          {currentSync.label && (
            <span
              className={cn(
                "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium",
                currentSync.canPull || currentSync.canPush || currentSync.canForcePush
                  ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
                  : "bg-black/5 text-neutral-400 dark:bg-white/5",
              )}
            >
              {currentSync.label}
            </span>
          )}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={cn(
              "h-4 w-4 shrink-0 text-neutral-400 transition-transform",
              navOpen && "rotate-180",
            )}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        <WorktreeIndicator />

        {openPr && (
          <button type="button"
            onClick={() => {
              // Select the PR first so the detail pane shows this one, not a
              // stale selection, when the PRs view opens.
              m.selectPr(openPr.num);
              m.selectTab("pulls");
            }}
            title={t("actionBar.openPrTitle", { num: openPr.num, title: openPr.title })}
            className={cn(
              "flex h-8 flex-none items-center gap-1 rounded-lg border px-2 text-[12.5px] font-medium",
              "border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15",
              focusRing,
            )}
          >
            <PullRequestIcon className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span className="font-mono text-emerald-600 dark:text-emerald-400">#{openPr.num}</span>
          </button>
        )}
        {openPr && (
          <PrChecksIndicator
            pr={openPr}
            onOpen={m.closeNav}
            onOpenChecks={() => {
              m.selectPr(openPr.num);
              m.setPrTab("checks");
              m.selectTab("pulls");
            }}
          />
        )}

        {!remote && forge && providerState && (
          <ProviderIndicator
            className="ml-auto"
            state={providerState}
            forge={forge}
            prCount={prCount}
            errorDetail={m.accountsError}
            onViewPrs={() => m.selectTab("pulls")}
            onSignIn={() => m.openSettings("accounts")}
            onOpenRepoSettings={m.openRepoSettings}
            onOpen={m.closeNav}
          />
        )}
        {remote && <RemoteHostIndicator className="ml-auto" />}
        {/* Bare divider — the row's gap-2 already spaces it; the shared Separator's
            own margin would double that. */}
        {(remote || (forge && providerState)) && (
          <span className="h-5 w-px flex-none bg-black/10 dark:bg-white/10" aria-hidden />
        )}

        <div className={cn("flex items-center gap-0.5", !(forge && providerState) && !remote && "ml-auto")}>
          <ToolbarAction
            label={t("actionBar.fetch")}
            icon={<FetchIcon />}
            onClick={m.runFetch}
            pending={busy === "fetch"}
            disabled={(loading && busy !== "fetch") || fetchBlocked || !summary}
          />
          <ToolbarAction
            label={t("actionBar.pull")}
            icon={<PullIcon />}
            onClick={m.runPull}
            pending={busy === "pull"}
            disabled={
              (loading && busy !== "pull") ||
              busy === "fetch" ||
              fetchBlocked ||
              !summary ||
              !currentSync.canPull
            }
            title={
              currentSync.canPull
                ? currentSync.title
                : t("actionBar.pullUnavailable", { syncTitle: currentSync.title })
            }
          />
          <ToolbarAction
            label={t("actionBar.push")}
            icon={<PushIcon />}
            onClick={m.runPush}
            pending={busy === "push"}
            disabled={
              (loading && busy !== "push") ||
              busy === "fetch" ||
              fetchBlocked ||
              !summary ||
              !currentSync.canPush
            }
            title={
              currentSync.canPush
                ? currentSync.title
                : t("actionBar.pushUnavailable", { syncTitle: currentSync.title })
            }
          />
          {currentSync.canForcePush && (
            <ToolbarAction
              label={t("actionBar.forcePush")}
              icon={<PushIcon />}
              onClick={m.runForcePush}
              pending={busy === "push"}
              disabled={(loading && busy !== "push") || busy === "fetch" || fetchBlocked || !summary}
              title={t("actionBar.forcePushTitle", {
                branch: currentBranch,
                syncTitle: currentSync.title,
              })}
              wide
            />
          )}
          <ToolbarAction label={t("actionBar.branch")} icon={<BranchIcon />} onClick={m.openCreateBranch} disabled={!summary} />
          <MergeHistoryControls
            actions={mergeHistoryActions}
            disabled={!summary}
            onOpenRecovery={m.openRecovery}
            onOpen={m.closeNav}
          />
          <ToolbarAction
            label={t("actionBar.stash")}
            icon={<StashIcon />}
            onClick={m.stash}
            disabled={loading || workCount === 0}
          />
          <Separator />
          <ToolbarAction
            label={t("actionBar.terminal")}
            icon={<TerminalIcon />}
            disabled={!summary}
            active={m.terminalVisible}
            onClick={m.toggleTerminal}
            wide
          />
        </div>
      </div>
    </div>
  );
};
