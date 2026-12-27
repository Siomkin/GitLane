// The toolbar's view model (GL-182): every store selector, the one-at-a-time
// network-op busy state, branch/PR/provider derivations, PR badge polling, and
// the command callbacks — extracted so `ActionBar.tsx` stays a composition of
// presentational leaves. No JSX here; the component owns only render structure
// and the DOM-anchored navigator dismissal.

import { useEffect, useRef, useState } from "react";
import {
  currentBranchSyncView,
  publishUsesConfiguredUpstream,
  resolveDefaultPublishTarget,
} from "@/lib/branchSync";
import type { CurrentBranchSyncView } from "@/lib/branchSync";
import { workingChangeCount } from "@/lib/changeSummary";
import { i18n } from "@/lib/i18n";
import type { LeftTab } from "@/lib/ui";
import type { PrSummary } from "@/lib/prs";
import { BranchKind, type RepoForge, type RepoSummary } from "@/lib/api";
import { confirmLeasedForcePush } from "@/components/chrome/overlays/menus/forcePushConfirm";
import { useAccounts } from "@/store/accounts";
import { usePulls } from "@/store/pulls";
import { prListRequestKey } from "@/store/pullsQueue";
import { useRepo } from "@/store/repo";
import { overlayOpenDialogs, useUi } from "@/store/ui";
import type { RepoSettingsSection, SettingsTab } from "@/store/ui";
import { deriveProviderState } from "./provider-indicator";
import type { ProviderState } from "./provider-indicator";
import { prCapabilities } from "@/lib/remotes/forgeHelp";
import { currentBranchLabel, findOpenPr, transportConfigured } from "./actionBarModel";

/** Network ops that surface a per-button spinner driven by their command promise. */
export type NetOp = "fetch" | "pull" | "push";

const PR_BADGE_REFRESH_MS = 60_000;

export interface ActionBarModel {
  summary: RepoSummary | null;
  forge: RepoForge | null;
  loading: boolean;
  /** The in-flight network op (its button shows the spinner), if any. */
  busy: NetOp | null;
  /** Another repository may still be finishing a fetch after a tab switch. */
  fetchBlocked: boolean;
  showPulls: boolean;
  workCount: number;
  prCount: number;
  currentBranch: string;
  currentSync: CurrentBranchSyncView;
  openPr: PrSummary | undefined;
  providerState: ProviderState | null;
  accountsError: string | null;
  navOpen: boolean;
  /** An overlay raised *from* the navigator — a row's right-click menu, or a
   * dialog one of those menus went on to open — is up, so the navigator must
   * suspend its own dismissal. See the ActionBar. */
  navOverlayBlocking: boolean;
  terminalVisible: boolean;
  // Commands
  selectTab: (tab: LeftTab) => void;
  toggleNav: () => void;
  closeNav: () => void;
  runFetch: () => void;
  runPull: () => void;
  runPush: () => void;
  runForcePush: () => void;
  stash: () => void;
  openCreateBranch: () => void;
  openRecovery: () => void;
  toggleTerminal: () => void;
  openSettings: (tab?: SettingsTab) => void;
  openRepoSettings: (section?: RepoSettingsSection) => void;
  /** Open the PRs view on this open pull request. */
  showOpenPr: (num: number, tab?: Parameters<ReturnType<typeof useUi.getState>["setPrTab"]>[0]) => void;
}

export function useActionBarModel(): ActionBarModel {
  const summary = useRepo((state) => state.summary);
  const forge = useRepo((state) => state.forge);
  const remotes = useRepo((state) => state.remotes);
  const branches = useRepo((state) => state.branches);
  const loading = useRepo((state) => state.loading);
  const fetchingPath = useRepo((state) => state.fetchingPath);
  const fetch = useRepo((state) => state.fetch);
  const pull = useRepo((state) => state.pull);
  const push = useRepo((state) => state.push);
  const forcePush = useRepo((state) => state.forcePush);
  const publishBranch = useRepo((state) => state.publishBranch);
  const stash = useRepo((state) => state.stash);
  const changes = useRepo((state) => state.changes);
  const pullRequests = usePulls((state) => state.pullRequests);
  const loadPullRequests = usePulls((state) => state.loadPullRequests);
  const activeTab = useUi((state) => state.leftTab);
  const setLeftTab = useUi((state) => state.setLeftTab);
  const setCreateBranchOpen = useUi((state) => state.setCreateBranchOpen);
  const openSettings = useUi((state) => state.openSettings);
  const openRepoSettings = useUi((state) => state.openRepoSettings);
  const toggleTerminal = useUi((state) => state.toggleTerminal);
  const openRecovery = useUi((state) => state.openRecovery);
  const terminalVisible = useUi((state) => state.terminalView !== "hidden");
  const navOpen = useUi((state) => state.navOpen);
  // These all render as App-level siblings outside the toolbar's wrapper, so
  // without this the one dismissing press would tear down the navigator under
  // the layer it was meant to close. The dialogs matter as much as the menus:
  // `requestConfirm` and friends clear the menu but leave the navigator open,
  // and the navigator's Escape handler runs in the capture phase and stops
  // propagation — so an unsuspended navigator swallows Escape from a confirm
  // that listens on window's bubble phase, closing the wrong layer.
  const navOverlayBlocking = useUi(
    (state) =>
      // Any open menu suspends outside-click dismissal. Wider than the old
      // five-field list (commit/file/wip now block too) — deliberate: every
      // menu mounts in AppOverlays and owns Escape while up (GL-363). Every
      // modal dialog too, from the one list the dialogs slice keeps — a
      // navigator-raised delete-worktree / hand-off must own Escape as well.
      state.menu !== null ||
      overlayOpenDialogs(state) ||
      state.createBranchOpen,
  );
  const toggleNav = useUi((state) => state.toggleNav);
  const closeNav = useUi((state) => state.closeNav);
  const requestPrompt = useUi((state) => state.requestPrompt);
  const requestConfirm = useUi((state) => state.requestConfirm);
  const selectPr = useUi((state) => state.selectPr);
  const setPrTab = useUi((state) => state.setPrTab);
  const setPrFilter = useUi((state) => state.setPrFilter);
  const accounts = useAccounts((state) => state.accounts);
  const accountsError = useAccounts((state) => state.accountsError);
  const accountsLoading = useAccounts((state) => state.accountsLoading);
  const repoAccountRef = useAccounts((state) => state.repoAccountRef);
  const prAuthReady = useAccounts((state) => state.prAuthFor(forge?.kind).ready);
  const awaitsForgeAuth = useAccounts((state) => state.prAuthFor(forge?.kind).awaitsForgeAuth);
  const forgeAuthSettled = useAccounts(
    (state) => !state.forgeAuthLoading && (state.forgeAuth.length > 0 || state.forgeAuthError !== null),
  );

  // Per-button in-flight state for the network ops. The store's single global
  // `loading` flag can't say which button is busy (and `pull`/`push` don't even
  // toggle it), so we track each spinner against its own awaited command promise.
  // `busyRef` is the synchronous re-entry guard — `busy` state lags a render, so
  // a fast double-click (or starting a second op before the first resolves)
  // would otherwise run twice and clear `busy` while the first is still in
  // flight. Only one network op runs at a time.
  const [busy, setBusy] = useState<NetOp | null>(null);
  const busyRef = useRef(false);
  const run = (key: NetOp, action: () => Promise<unknown>) => async () => {
    // Automatic fetch does not pass through this component-local guard. A
    // manual Fetch may join the active fetch for the same displayed repo (the
    // store coalesces it); every other toolbar transport stays blocked.
    const repo = useRepo.getState();
    const joinsDisplayedFetch =
      key === "fetch" && repo.fetchingPath !== null && repo.fetchingPath === repo.summary?.path;
    if (busyRef.current || (repo.fetchingPath !== null && !joinsDisplayedFetch)) return;
    busyRef.current = true;
    setBusy(key);
    try {
      await action();
    } catch (e) {
      // Store network actions surface their own failures (error toast) and
      // resolve; a rejection here is a contract violation. Log it rather than
      // leaving an unhandled rejection — the finally below already guarantees
      // the toolbar can never stay locked (GL-182 review).
      console.warn(`${key}: network action rejected`, e);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  // Distinct changed files (conflicts included), so the toolbar badge agrees
  // with the WIP row's per-type breakdown — a path staged *and* edited in the
  // worktree counts once, not twice.
  const workCount = workingChangeCount(changes);
  // Badge counts only open PRs — the list is fetched `--state all`, but a tab
  // badge should reflect what needs attention, not merged/closed history.
  const prCount = pullRequests.filter((pr) => pr.state === "open").length;

  const currentBranch = currentBranchLabel(summary);
  const currentSync = currentBranchSyncView(summary, branches);
  const openPr = findOpenPr(summary, pullRequests);

  // Remote-provider status: forge detection (backend) combined with PR/API auth
  // state and the remote URL's transport-auth signal. A GCM-backed HTTPS username
  // or SSH key means fetch/push can work even when provider PR auth is absent.
  const providerState: ProviderState | null = forge
    ? deriveProviderState(forge, {
        accounts,
        accountsError,
        accountsLoading,
        repoAccountRef,
        prAuthReady,
        awaitsForgeAuth,
        transportConfigured: transportConfigured(remotes),
        forgeAuthSettled,
      })
    : null;

  // The PR badge is always visible in the toolbar, so keep its count warm even
  // before the PR panel opens. Foreground loads still happen in LeftPanel for a
  // visible spinner; these quiet loads just keep the badge current. The effect
  // is keyed by the primitives that actually own the polling identity — repo
  // path, forge kind, and the PR-API account the loads authenticate as
  // (GL-182; this effect carried the repo's last hook-lint warning).
  const repoPath = summary?.path ?? null;
  const fetching = repoPath !== null && fetchingPath === repoPath;
  const forgeKind = forge?.kind ?? null;
  // Badge polling follows the capabilities the forge's adapter declares; a
  // forge still being detected doesn't poll yet.
  const prsSupported = !!forge && prCapabilities(forge) !== null;
  // The account identity behind `loadPullRequests` is `prAccountRef()` — the gh
  // binding for GitHub, but glab readiness / native keychain tokens for GitLab
  // and Bitbucket, which change WITHOUT `repoAccountRef` changing (saving or
  // deleting a provider token, glab auth flipping). Fold the resolved ref into
  // the same request key the pulls store computes, so any auth change re-arms
  // polling immediately instead of staying stale until the next tick (GL-184).
  // `prAuthReady` must ALSO key the effect: zero-config CLI sessions (e.g. glab
  // or origin) resolve to a null account both before and after authentication —
  // only the backend transport changes — so the request key alone can't see that flip.
  const prPollKey = useAccounts((state) => prListRequestKey(repoPath ?? "", state.prAccountRef()));
  useEffect(() => {
    if (!repoPath || !prsSupported) return;
    void loadPullRequests(false, true);
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void loadPullRequests(false, true);
    }, PR_BADGE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [repoPath, forgeKind, prsSupported, prPollKey, prAuthReady, loadPullRequests]);

  const selectTab = (tab: LeftTab) => {
    closeNav();
    if (tab !== "changes" && useRepo.getState().fileView?.surface === "diff") {
      useRepo.getState().guardDirtyFileView(() => {
        useRepo.getState().closeRepoFile();
        setLeftTab(tab);
      });
      return;
    }
    setLeftTab(tab);
  };

  const runPush = () => {
    const branch = summary?.headBranch;
    if (branch && currentSync.needsPublishPrompt) {
      const info = branches.find((b) => b.kind === BranchKind.Local && b.name === branch);
      const upstreamResolves = publishUsesConfiguredUpstream(info, branches);
      const { target: defaultValue, remote: defaultRemote } = resolveDefaultPublishTarget(
        branches,
        branch,
        info?.upstream,
        upstreamResolves,
        info?.upstreamRemote,
      );
      requestPrompt({
        title: i18n.t("chrome:actionBar.publish.title", { branch }),
        message: i18n.t("chrome:actionBar.publish.message", { branch }),
        placeholder: i18n.t("chrome:actionBar.publish.placeholder"),
        defaultValue,
        confirmLabel: i18n.t("chrome:actionBar.publish.confirm"),
        // `publishBranch` rejects for its caller to toast (runOp contract);
        // `push` toasts its own failures.
        onSubmit: (upstream) =>
          void run("push", () =>
            publishBranch(branch, upstream, upstream === defaultValue ? defaultRemote : undefined).catch(
              (error: unknown) => useUi.getState().showToast(error, "error"),
            ),
          )(),
      });
      return;
    }
    void run("push", push)();
  };

  const runForcePush = () => {
    const branch = summary?.headBranch;
    if (!branch || !currentSync.canForcePush) return;
    confirmLeasedForcePush({
      requestConfirm,
      repoPath,
      branch,
      forcePush,
      run: (op) => void run("push", op)(),
    });
  };

  return {
    summary,
    forge,
    loading,
    busy: busy ?? (fetching ? "fetch" : null),
    fetchBlocked: fetchingPath !== null && !fetching,
    showPulls: activeTab === "pulls",
    workCount,
    prCount,
    currentBranch,
    currentSync,
    openPr,
    providerState,
    accountsError,
    navOpen,
    navOverlayBlocking,
    terminalVisible,
    selectTab,
    toggleNav,
    closeNav,
    runFetch: () => void run("fetch", fetch)(),
    runPull: () => void run("pull", pull)(),
    runPush,
    runForcePush,
    stash,
    openCreateBranch: () => setCreateBranchOpen(true),
    openRecovery,
    toggleTerminal,
    openSettings,
    openRepoSettings,
    showOpenPr: (num, tab = "info") => {
      // The detail pane only shows a PR that the list's filter lets through.
      if (useUi.getState().prFilter === "closed") setPrFilter("open");
      selectPr(num);
      setPrTab(tab);
      selectTab("pulls");
    },
  };
}
