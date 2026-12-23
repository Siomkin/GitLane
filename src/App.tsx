import { useRemoteSessionEvents } from "@/hooks/useRemoteSessionEvents";
import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { AppOverlays, CenterWorkspace, ErrorBanner, useAppBootstrap, useCenterView } from "./app-shell";
import { SHELL_VIEW, shellView } from "./app-shell/shellView";
import { deriveShellLayout, shellLayoutColumns } from "./app-shell/shellLayout";
import { OpeningOverlay } from "./app-shell/OpeningOverlay";
import { ActionBar } from "./components/chrome/action-bar";
import { BranchNavigatorOverlay } from "./components/navigation/branch-navigator/BranchNavigatorOverlay";
import { BranchSidebar } from "./components/navigation/branch-navigator/BranchSidebar";
import { Resizer } from "./components/ui/Resizer";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { ErrorFallback } from "./components/ui/ErrorFallback";
import { Loading } from "./components/ui/Loading";
import { TerminalLayer } from "./features/terminal/TerminalPanel";
import { TitleBar } from "./components/chrome/TitleBar";
import { WindowResizeHandles } from "./components/chrome/WindowResizeHandles";
import { MissingRepoScreen } from "./features/missing-repo";
import { ONBOARDING_MODE, RepoOnboarding } from "./features/onboarding";
import { FolderDropLayer } from "./components/chrome/overlays/FolderDropLayer";
import { LeftPanel } from "./features/pull-requests/left-panel/LeftPanel";
import { ConflictWorkspace, OperationAdvisoryBanner, OperationUnavailableBanner } from "./features/conflicts";
import { RightPanel } from "./features/changes/right-panel/RightPanel";
import { RightPanelRail } from "./features/changes/right-panel/RightPanelRail";
import { cn } from "./lib/cn";
import { accentVars } from "./lib/accent";
import { isMac, isTauri } from "./lib/platform";
import { isRestoringShell, useRepo } from "./store/repo";
import { useUi } from "./store/ui";
import { useResolvedTheme } from "./hooks/useResolvedTheme";
import { useAutoFetch } from "./hooks/useAutoFetch";
import "./App.css";

const App = () => {
  const { t } = useTranslation("chrome");
  const summary = useRepo((state) => state.summary);
  const missingRepo = useRepo((state) => state.missingRepo);
  const restoringSession = useRepo((state) =>
    isRestoringShell(state.sessionRestorePhase, state.pendingOpen !== null),
  );
  const operationKind = useRepo((state) => state.operation?.kind);
  const operationAdvisory = useRepo((state) => state.operationAdvisory);
  // The last operation-status read failed: the operation shown (if any) is the
  // last known one, and the banner says so until a read succeeds again.
  const operationUnavailable = useRepo((state) => state.unavailableSections.operation ?? null);
  const hasConflictedFiles = useRepo((state) => state.changes.conflicted.length > 0);
  const theme = useResolvedTheme();
  const accent = useUi((state) => state.accent);
  const accentStyle = useMemo(() => accentVars(accent, theme === "dark"), [accent, theme]);
  const leftWidth = useUi((state) => state.leftWidth);
  const rightWidth = useUi((state) => state.rightWidth);
  const rightPanelCollapsed = useUi((state) => state.rightPanelCollapsed);
  const navOpen = useUi((state) => state.navOpen);
  const navPinned = useUi((state) => state.navPinned);
  const navSidebarWidth = useUi((state) => state.navSidebarWidth);
  const adjustLeftWidth = useUi((state) => state.adjustLeftWidth);
  const adjustRightWidth = useUi((state) => state.adjustRightWidth);
  const setRightPanelCollapsed = useUi((state) => state.setRightPanelCollapsed);
  const adjustNavSidebarWidth = useUi((state) => state.adjustNavSidebarWidth);
  const closeNav = useUi((state) => state.closeNav);
  const onboardingOpen = useUi((state) => state.onboardingOpen);
  const closeOnboarding = useUi((state) => state.closeOnboarding);

  useAppBootstrap();
  useAutoFetch();
  useRemoteSessionEvents();

  // The derived view machine (see store/centerView.ts). An active
  // merge/rebase/cherry-pick/revert takes over the center pane: the repo is in
  // a blocking conflicted state, so the dedicated resolution workspace
  // supersedes the history/changes/PR views (and gates normal commit/stage
  // flows) until the operation is continued or aborted.
  const view = useCenterView();
  // The derived shell (see app-shell/shellView.ts). Four mutually exclusive
  // chrome states, plus whether onboarding is raised as an overlay over the
  // workspace or missing-repo view. `onboardingOpen` does not affect the
  // no-repo start state — that is always inline onboarding.
  const shell = shellView({
    hasSummary: !!summary,
    hasMissingRepo: !!missingRepo,
    restoringSession,
    onboardingOpen,
  });

  // The grid shape (see app-shell/shellLayout.ts) — one derivation feeding both
  // the column template and the JSX dispatch below, so the two cannot drift
  // apart. Screen chrome stays in shellView (GL-377); this is the layout arm.
  const layout = deriveShellLayout({ view, navPinned });
  const gridTemplateColumns = shellLayoutColumns(layout, {
    leftWidth,
    rightWidth,
    navSidebarWidth,
    rightPanelCollapsed,
  });

  // The floating overlay and the docked sidebar are mutually exclusive: clear
  // any stale `navOpen` when returning from Pull Requests or Conflict into the
  // pinned history workspace so it cannot resurface later.
  useEffect(() => {
    if (layout === "inspect-pinned" && navOpen) closeNav();
  }, [layout, navOpen, closeNav]);

  return (
    <div
      className={cn(
        "gp-root flex h-screen min-h-screen flex-col overflow-hidden bg-neutral-100 text-neutral-800 dark:bg-neutral-900 dark:text-neutral-100",
        theme === "dark" && "dark",
      )}
      style={accentStyle}
    >
      <TitleBar />

      <ErrorBanner />

      {summary && <ActionBar />}

      {/* Persistent positioned shell spanning the area below the toolbar (or
          below the title bar when no repo is open). It is ALWAYS mounted so the
          floating TerminalLayer inside it never unmounts on a repo open/close/
          switch — that's what lets each repo's panes + PTYs survive (closing the
          active repo no longer resets the neighbour's terminal). It also gives
          the absolutely-positioned drawer its positioning context. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {shell.view === SHELL_VIEW.Workspace ? (
          <div className="flex min-h-0 flex-1 flex-col px-2.5 pb-2.5">
            {operationUnavailable !== null && (
              <OperationUnavailableBanner message={operationUnavailable} />
            )}
            {operationAdvisory && layout !== "conflict" && (
              <OperationAdvisoryBanner advisory={operationAdvisory} hasConflicts={hasConflictedFiles} />
            )}
            {/* Mounted for as long as the operation lasts: "Browse repo" shrinks
                it to its banner above the grid, and coming back finds every
                draft and agent run where it was. */}
            {operationKind && (
              <ErrorBoundary
                key={`${summary?.path}:${operationKind}`}
                resetKeys={[layout]}
                fallback={({ error, reset }) => (
                  <ErrorFallback
                    message={t("shell.viewError", { message: error.message })}
                    onRetry={reset}
                    className="mb-2.5 rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800"
                  />
                )}
              >
                <ConflictWorkspace />
              </ErrorBoundary>
            )}
            {layout !== "conflict" && (
              <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns }}>
                {layout === "pulls" ? (
                  <>
                    {/* Boundaried so a PR-list crash drops only the list, and the
                        selected PR's detail stays usable beside it. */}
                    <ErrorBoundary
                      resetKeys={[summary?.path]}
                      fallback={({ reset }) => (
                        <ErrorFallback
                          message={t("shell.prListError")}
                          onRetry={reset}
                          className="rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800"
                        />
                      )}
                    >
                      <LeftPanel />
                    </ErrorBoundary>
                    <Resizer onResize={adjustLeftWidth} />
                    <CenterWorkspace />
                  </>
                ) : (
                  <>
                    {layout === "inspect-pinned" && <BranchSidebar key="branch-sidebar" />}
                    {layout === "inspect-pinned" && (
                      <Resizer key="nav-resizer" onResize={adjustNavSidebarWidth} />
                    )}
                    <CenterWorkspace key="center-workspace" />
                    {rightPanelCollapsed ? (
                      <>
                        <div key="right-spacer" aria-hidden="true" />
                        <RightPanelRail key="right-panel-rail" />
                      </>
                    ) : (
                      <>
                        <Resizer
                          key="right-resizer"
                          onResize={(dx) => adjustRightWidth(-dx)}
                          collapseAction={{
                            onClick: () => setRightPanelCollapsed(true),
                            label: t("rightPanel.collapse", { ns: "changes" }),
                            direction: "right",
                          }}
                        />
                        <RightPanel key="right-panel" />
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        ) : shell.view === SHELL_VIEW.Missing ? (
          // A tab whose path no longer resolves (GL-108): the dedicated recovery
          // state replaces the workspace — never a banner over another repo.
          <MissingRepoScreen />
        ) : shell.view === SHELL_VIEW.Restoring ? (
          // A restored open that outlasts the overlay delay says what it waits
          // on (host, phase, Cancel); a quick one never shows more than this.
          <OpeningOverlay fallback={<Loading label={t("shell.restoringWorkspace")} className="flex-1" />} />
        ) : (
          <RepoOnboarding mode={ONBOARDING_MODE.Inline} />
        )}

        {/* Full-height left branch navigator overlay when unpinned (or opened
            while pulls/conflict owns the left pane) — floats over the workspace
            grid without squeezing columns, and stays mutually exclusive with
            the docked sidebar. */}
        {shell.view === SHELL_VIEW.Workspace && layout !== "inspect-pinned" && (
          <BranchNavigatorOverlay />
        )}

        {/* Floating terminal overlay — overlays the workspace without resizing
            it, and stays mounted across repo switches/closes (its own drawer
            hides itself when no repo is open). Boundaried so a PTY/render crash
            drops only the terminal. */}
        <ErrorBoundary
          resetKeys={[summary?.path]}
          fallback={({ reset }) => (
            <ErrorFallback message={t("shell.terminalError")} onRetry={reset} />
          )}
        >
          <TerminalLayer />
        </ErrorBoundary>

        {/* A slow open's progress (tab-open-progress); startup restore has its
            own "Restoring workspace…" screen. */}
        {shell.view !== SHELL_VIEW.Restoring && <OpeningOverlay />}
      </div>

      {/* Onboarding raised from the tab strip while a repo (or the missing-repo
          state) is showing; the no-repo start state renders it inline instead. */}
      {shell.onboardingOverlay && (
        <RepoOnboarding mode={ONBOARDING_MODE.Overlay} onClose={closeOnboarding} />
      )}

      <AppOverlays />

      {/* Native OS file/folder drags over the window (issue #717) — isolated
          in its own leaf so hover toggles never re-render App. */}
      <FolderDropLayer />

      {/* Frameless-window edge resize grips (Windows/Linux only, inside Tauri). */}
      {!isMac && isTauri && <WindowResizeHandles />}
    </div>
  );
};

export default App;
