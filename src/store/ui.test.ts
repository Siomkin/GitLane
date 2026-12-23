import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useRepo } from "./repo";
import { useNotifications } from "./notifications";
import { useTerminals } from "./terminals";
import { api } from "@/lib/api";
import { applyLocale } from "@/lib/i18n";
import { ShortcutId } from "@/lib/shortcuts";
import { acpAgent } from "@/test/agents";
import { DRAFT_PATCH_MAX_BYTES, withStagedDiff } from "./ui/composer";
import { AiActionScopeKind } from "@/features/agents/ai-actions";
import {
  actionMenuOf, commitMenuOf, contextMenuOf, DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS,
  fileMenuOf, FileMenuKind, isDefaultGraphColumnPrefs, MenuKind, NavViewMode,
  overlayOpen, persistedUiState, migrateUiState, sanitizeNavViewMode, useUi,
} from "./ui";
import { sanitizeCollapsedNavGroups } from "./ui/navigator";


/** Let an already-resolved promise chain settle. The ACP draft path has no
 *  timers to advance — it awaits one IPC call — so the mailbox tests' fake
 *  timers are neither needed nor available here. */
const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

// View-routing transitions (GL-155): the tab state lives here so store actions
// — not component effects — own its transitions.
beforeEach(() => {
  // Clear the outgoing repo *first*: `onRepoSwitched` restores the terminal
  // chrome remembered for `summary.path`, so switching away from a still-set
  // previous test's repo would carry that test's `terminalView` in as the
  // baseline rather than "hidden".
  useRepo.setState({ summary: null });
  // The store states what a repo switch resets (GL-358); this used to transcribe
  // that write set by hand, which is how a test stops testing the real thing.
  useUi.getState().onRepoSwitched({ dropRunningHandoff: true });
  // What a switch deliberately preserves, put back to a known baseline.
  useUi.setState({
    handoffRunning: false,
    terminalViewByRepo: {},
    terminalHeight: 480,
    terminalHorizontalLayout: null,
    createPrGeneration: 0,
  });
  useTerminals.setState({ byRepo: {} });
});

afterEach(() => {
  vi.useRealTimers();
  // The composer tests stub the ACP IPC wrappers on `api`.
  vi.restoreAllMocks();
  useUi.setState({ agentCommitDraft: null });
});

describe("view-tab transitions", () => {
  it("openChangesView lands on the changes tab in the requested flavour", () => {
    useUi.getState().openChangesView(true);
    expect(useUi.getState().leftTab).toBe("changes");
    expect(useUi.getState().changesAll).toBe(true);

    useUi.getState().openChangesView();
    expect(useUi.getState().changesAll).toBe(false);
  });

  it("openCommit reveals the inline composer in the Working Changes inspector", () => {
    useUi.setState({
      leftTab: "history",
      rightTab: "files",
      changesAll: true,
      rightPanelCollapsed: true,
    });

    useUi.getState().openCommit();

    expect(useUi.getState()).toMatchObject({
      leftTab: "changes",
      rightTab: "details",
      changesAll: false,
      rightPanelCollapsed: false,
    });
  });

  it("onWorkingTreeClean leaves the changes view but never touches other tabs", () => {
    useUi.setState({ leftTab: "changes" });
    useUi.getState().onWorkingTreeClean();
    expect(useUi.getState().leftTab).toBe("history");

    useUi.setState({ leftTab: "pulls" });
    useUi.getState().onWorkingTreeClean();
    expect(useUi.getState().leftTab).toBe("pulls");
  });

  it("onRepoSwitched atomically clears repo-bound views, dialogs, drafts, and chrome", () => {
    useUi.setState({
      leftTab: "changes",
      changesAll: true,
      // Outranks the history tab in deriveCenterView — a leftover one would
      // render the previous repo's oid against the new repo.
      stackedReview: { kind: "commit", oid: "abc123", title: "Old repo commit" },
      navOpen: true,
      draggingFrom: { name: "old-branch", kind: "local" },
      menu: { kind: MenuKind.Action, state: {
        x: 1,
        y: 2,
        from: { name: "old-branch", kind: "local" },
        to: { kind: "commit", sha: "old-oid", shortSha: "old" },
      } },
      reviewNotes: [
        {
          id: "work#a.ts#R1-R1",
          surface: "work",
          file: "a.ts",
          side: "R",
          line: 1,
          fromRef: "R1",
          toRef: "R1",
          lineRef: "R1",
          code: "x",
          body: "note",
        },
      ],
      agentMessageOpen: true,
      aiActions: { kind: AiActionScopeKind.Commits, commits: ["old-oid"] },
      histSearchOpen: true,
      histQuery: "fix",
      histFilter: "merges",
      histFilterOpen: true,
      onboardingOpen: true,
      commitMsg: "old message",
      agentCommitDraft: {
        token: "old-token",
        agentName: "codex",
        repoPath: "/old-repo",
        startedAt: 1,
      },
      repoSettingsOpen: true,
      createBranchOpen: true,
      createBranchStart: "old-base-oid",
      createBranchName: "old-branch-name",
      createPrOpen: true,
      createPrGeneration: 41,
      recoveryOpen: true,
      confirm: { title: "Reset old repo?", onConfirm: () => {} },
      prompt: { title: "Old repo tag", onSubmit: () => {} },
      handoff: { branch: "old-branch", sourcePath: "/old-repo", sourceChanges: 1 },
      handoffRunning: false,
      deleteWorktree: { branch: "old-branch", worktreePath: "/old-worktree" },
      removeDetached: {
        targets: [
          {
            name: "old-detached",
            path: "/old-detached",
            branch: null,
            head: "old-detached-oid",
            isMain: false,
            bare: false,
            locked: false,
            prunable: false,
          },
        ],
      },
    });

    useUi.getState().onRepoSwitched();

    const s = useUi.getState();
    expect(s.leftTab).toBe("history");
    expect(s.changesAll).toBe(false);
    expect(s.stackedReview).toBeNull();
    expect(s.navOpen).toBe(false);
    expect(s.draggingFrom).toBeNull();
    expect(s).toMatchObject({
      menu: null,
    });
    expect(s.reviewNotes).toEqual([]);
    expect(s.agentMessageOpen).toBe(false);
    expect(s.aiActions).toBeNull();
    expect(s.histSearchOpen).toBe(false);
    expect(s.histQuery).toBe("");
    expect(s.histFilter).toBe("all");
    expect(s.histFilterOpen).toBe(false);
    expect(s.onboardingOpen).toBe(false);
    expect(s.commitMsg).toBe("");
    expect(s.agentCommitDraft).toBeNull();
    expect(s.repoSettingsOpen).toBe(false);
    expect(s.createBranchOpen).toBe(false);
    expect(s.createBranchStart).toBeNull();
    expect(s.createBranchName).toBeNull();
    expect(s.createPrOpen).toBe(false);
    expect(s.createPrGeneration).toBe(42);
    expect(s.recoveryOpen).toBe(false);
    expect(s.confirm).toBeNull();
    expect(s.prompt).toBeNull();
    expect(s.handoff).toBeNull();
    expect(s.deleteWorktree).toBeNull();
    expect(s.removeDetached).toBeNull();
  });

  it("onRepoSwitched drops the selected PR — its number means another PR in the next repo", () => {
    useUi.getState().selectPr(12);
    useUi.getState().setPrTab("diff");

    useUi.getState().onRepoSwitched();

    expect(useUi.getState().prSelected).toBeNull();
    expect(useUi.getState().prTab).toBe("info");
  });

  it("keeps terminal visibility scoped to each repository", () => {
    useRepo.setState({
      summary: {
        path: "/repoA",
        workdir: "/repoA",
        headBranch: "main",
        headOid: "a",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
    });
    useUi.getState().expandTerminal();
    expect(useUi.getState().terminalViewByRepo).toEqual({ "/repoA": "open" });

    useRepo.setState({
      summary: {
        path: "/repoB",
        workdir: "/repoB",
        headBranch: "main",
        headOid: "b",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
    });
    useUi.getState().onRepoSwitched();
    expect(useUi.getState().terminalView).toBe("hidden");

    useUi.getState().expandTerminal();
    expect(useUi.getState().terminalViewByRepo["/repoB"]).toBe("open");

    useRepo.setState({
      summary: {
        path: "/repoA",
        workdir: "/repoA",
        headBranch: "main",
        headOid: "a",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
    });
    useUi.getState().onRepoSwitched();
    expect(useUi.getState().terminalView).toBe("open");
  });

  it("asks the ACP agent directly and lands its trimmed answer", async () => {
    const acpPrompt = vi.fn(
      async (
        _command: string,
        _repoPath: string,
        _model: string,
        _config: Record<string, string>,
        _prompt: string,
        _runId: string,
      ) => "feat(acp): draft over the protocol\n",
    );
    vi.spyOn(api, "acpPrompt").mockImplementation(acpPrompt);
    useUi.setState({ commitMsg: "" });

    useUi.getState().startAgentCommitDraft(
      { token: "acp-token", agentName: "codex", repoPath: "/repo", startedAt: Date.now() },
      "draft this commit",
      acpAgent("codex", { model: "gpt-5.6-sol[low]" }),
    );

    await flushMicrotasks();

    expect(acpPrompt).toHaveBeenCalledWith(
      "codex-acp",
      "/repo",
      "gpt-5.6-sol[low]",
      {},
      "draft this commit",
      "acp-token",
    );
    // No terminal is opened for a draft any more, and the answer is trimmed.
    expect(useTerminals.getState().byRepo["/repo"]).toBeUndefined();
    expect(useUi.getState().commitMsg).toBe("feat(acp): draft over the protocol");
    expect(useUi.getState().agentCommitDraft).toBeNull();
  });

  it("inlines the staged diff so the agent need not read it with tools", async () => {
    const acpPrompt = vi.fn(async (..._args: unknown[]) => "docs: add specs");
    vi.spyOn(api, "acpPrompt").mockImplementation(acpPrompt);
    const stagedPatch = vi.spyOn(api, "stagedPatch").mockResolvedValue("diff --git a/x b/x\n+one\n");

    useUi.getState().startAgentCommitDraft(
      { token: "diff-token", agentName: "codex", repoPath: "/repo", startedAt: Date.now() },
      "draft this commit",
      acpAgent("codex"),
    );
    await flushMicrotasks();

    expect(stagedPatch).toHaveBeenCalledWith("/repo", DRAFT_PATCH_MAX_BYTES);
    expect(acpPrompt.mock.calls[0]?.[4]).toBe(
      "draft this commit\n\nThe complete staged diff is below, so there is no need to run `git diff`.\n\n<staged-diff>\ndiff --git a/x b/x\n+one\n</staged-diff>",
    );
  });

  it("leaves the prompt as it is when the diff is over the cap or unreadable", () => {
    expect(withStagedDiff("draft", null)).toBe("draft");
    expect(withStagedDiff("draft", "")).toBe("draft");
  });

  it("launches no agent when the draft is stopped while the diff is read", async () => {
    const acpPrompt = vi.fn(async () => "never");
    vi.spyOn(api, "acpPrompt").mockImplementation(acpPrompt);
    vi.spyOn(api, "acpCancel").mockResolvedValue(true);
    vi.spyOn(api, "stagedPatch").mockResolvedValue("diff");

    useUi.getState().startAgentCommitDraft(
      { token: "early-stop", agentName: "codex", repoPath: "/repo", startedAt: Date.now() },
      "draft this commit",
      acpAgent("codex"),
    );
    useUi.getState().cancelAgentCommitDraft();
    await flushMicrotasks();

    expect(acpPrompt).not.toHaveBeenCalled();
  });

  it("stops the adapter when the draft is cancelled, not just the banner", async () => {
    // Clearing only the banner left the agent running unwatched for up to five
    // minutes, still able to call tools.
    const acpCancel = vi.fn(async () => true);
    vi.spyOn(api, "acpPrompt").mockResolvedValue("never lands");
    vi.spyOn(api, "acpCancel").mockImplementation(acpCancel);

    useUi.getState().startAgentCommitDraft(
      { token: "stop-token", agentName: "codex", repoPath: "/repo", startedAt: Date.now() },
      "draft this commit",
      acpAgent("codex"),
    );
    useUi.getState().cancelAgentCommitDraft();

    expect(acpCancel).toHaveBeenCalledWith("stop-token");
    expect(useUi.getState().agentCommitDraft).toBeNull();

    // Nothing running: Stop is a no-op rather than a stray cancel.
    acpCancel.mockClear();
    useUi.getState().cancelAgentCommitDraft();
    expect(acpCancel).not.toHaveBeenCalled();
  });

  it("stops a running draft's adapter on a repo switch or a newer draft", () => {
    const acpCancel = vi.fn(async () => true);
    vi.spyOn(api, "acpPrompt").mockReturnValue(new Promise(() => {}));
    vi.spyOn(api, "acpCancel").mockImplementation(acpCancel);
    const draft = (token: string) =>
      useUi.getState().startAgentCommitDraft(
        { token, agentName: "codex", repoPath: "/repo", startedAt: Date.now() },
        "draft this commit",
        acpAgent("codex"),
      );

    draft("first");
    draft("second");
    expect(acpCancel).toHaveBeenCalledWith("first");

    useUi.getState().onRepoSwitched();
    expect(acpCancel).toHaveBeenCalledWith("second");
    expect(useUi.getState().agentCommitDraft).toBeNull();
  });

  it("clears the ACP draft banner and reports why when the agent fails", async () => {
    vi.spyOn(api, "acpPrompt").mockRejectedValue(new Error("`missing-adapter` was not found."));

    useUi.getState().startAgentCommitDraft(
      { token: "acp-token", agentName: "codex", repoPath: "/repo", startedAt: Date.now() },
      "draft this commit",
      acpAgent("codex"),
    );
    await flushMicrotasks();

    // A stuck banner with no explanation was the old path's worst failure.
    expect(useUi.getState().agentCommitDraft).toBeNull();
    expect(useUi.getState().commitMsg).toBe("");
    expect(JSON.stringify(useNotifications.getState().toasts)).toContain("missing-adapter");
  });

  it("never touches the terminal while drafting", async () => {
    vi.spyOn(api, "acpPrompt").mockResolvedValue("fix: delivered");
    useUi.getState().hideTerminal();

    useUi.getState().startAgentCommitDraft(
      { token: "hidden-token", agentName: "codex", repoPath: "/repo", startedAt: Date.now() },
      "draft this commit",
      acpAgent("codex"),
    );
    await flushMicrotasks();

    expect(useUi.getState().commitMsg).toBe("fix: delivered");
    // Drafting used to open (and then collapse) a terminal tab. Over ACP it has
    // no business changing terminal chrome at all.
    expect(useUi.getState().terminalView).toBe("hidden");
    expect(useTerminals.getState().byRepo["/repo"]).toBeUndefined();
    expect(useUi.getState().terminalInject).toBeNull();
  });

  it("normalizes user-selected terminal edge positions", () => {
    useUi.getState().setTerminalHorizontalInsets(-20, 1280.4);
    expect(useUi.getState()).toMatchObject({
      // Floored at TERMINAL_EDGE_MARGIN so stored insets match what renders.
      terminalHorizontalLayout: { leftInset: 10, rightInset: 1280 },
    });

    useUi.getState().setTerminalHorizontalInsets(9000, 20);
    expect(useUi.getState()).toMatchObject({
      terminalHorizontalLayout: { leftInset: 8192, rightInset: 20 },
    });
  });

  it("persists the user-selected terminal size and position", () => {
    useUi.getState().adjustTerminalHeight(-120);
    useUi.getState().setTerminalVertical(120, 300);
    useUi.getState().setTerminalHorizontalInsets(180, 340);

    const partialize = useUi.persist.getOptions().partialize;
    const persisted = partialize?.(useUi.getState()) as Partial<ReturnType<typeof useUi.getState>>;

    expect(persisted).toMatchObject({
      terminalHeight: 300,
      terminalBottomInset: 120,
      terminalHorizontalLayout: { leftInset: 180, rightInset: 340 },
    });
  });

  it("caps terminal height growth to the container-derived maximum", () => {
    useUi.setState({ terminalHeight: 400 });
    // Without a cap, +600 would clamp only at the 860 ceiling.
    useUi.getState().adjustTerminalHeight(600);
    expect(useUi.getState().terminalHeight).toBe(860);

    // With a caller-supplied cap (room above a lifted floor), it stops there.
    useUi.setState({ terminalHeight: 400 });
    useUi.getState().adjustTerminalHeight(600, 500);
    expect(useUi.getState().terminalHeight).toBe(500);
  });

  it("normalizes the bottom inset and height set together", () => {
    useUi.getState().setTerminalVertical(-40, 9000);
    expect(useUi.getState()).toMatchObject({
      terminalBottomInset: 10,
      terminalHeight: 860,
    });
  });

  it("persists the skipped update version and drops a corrupt one on rehydrate", () => {
    try {
      useUi.getState().setSkippedUpdateVersion("2.5.0");
      const { partialize, merge } = useUi.persist.getOptions();
      expect(partialize?.(useUi.getState())).toMatchObject({ skippedUpdateVersion: "2.5.0" });

      const current = useUi.getState();
      expect(merge?.({ skippedUpdateVersion: "2.5.0" }, current).skippedUpdateVersion).toBe("2.5.0");
      expect(merge?.({ skippedUpdateVersion: 42 }, current).skippedUpdateVersion).toBeNull();
    } finally {
      useUi.getState().setSkippedUpdateVersion(null);
    }
  });

  it("sets, normalizes, clears, and persists identity colour overrides", () => {
    useUi.getState().setIdentityColor(" Jane@Example.com ", "#123456");
    expect(useUi.getState().identityColors).toEqual({ "jane@example.com": "#123456" });

    const partialize = useUi.persist.getOptions().partialize;
    const persisted = partialize?.(useUi.getState()) as Partial<ReturnType<typeof useUi.getState>>;
    expect(persisted.identityColors).toEqual({ "jane@example.com": "#123456" });

    useUi.getState().setIdentityColor("jane@example.com", null);
    expect(useUi.getState().identityColors).toEqual({});
  });

  it("ignores an agent draft that resolves after a repository switch", async () => {
    let resolveDraft: (draft: string) => void = () => {};
    // The composer calls `api.acpPrompt` directly, so that is what must hang.
    const acpPrompt = vi.spyOn(api, "acpPrompt").mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveDraft = resolve;
        }),
    );
    useUi.setState({ commitMsg: "keep this" });

    useUi.getState().startAgentCommitDraft(
      { token: "stale-token", agentName: "claude", repoPath: "/old-repo", startedAt: Date.now() },
      "draft this commit",
      acpAgent("claude"),
    );
    await flushMicrotasks();
    expect(acpPrompt).toHaveBeenCalledTimes(1);

    useUi.getState().onRepoSwitched();
    resolveDraft("fix: stale result");
    await flushMicrotasks();

    // The switch cleared the request; a late answer must not land in the new
    // repo's composer.
    expect(useUi.getState().agentCommitDraft).toBeNull();
    expect(useUi.getState().commitMsg).toBe("");
  });
});

describe("auto-fetch cadence (GL-221)", () => {
  it("accepts allowed values and sanitizes anything else to the default", () => {
    useUi.getState().setAutoFetchMinutes(30);
    expect(useUi.getState().autoFetchMinutes).toBe(30);
    useUi.getState().setAutoFetchMinutes(7 as never);
    expect(useUi.getState().autoFetchMinutes).toBe(15);
  });
});

// The persistence contract, now that the keys are declared across six slices
// plus this file (GL-357). Slicing must not change what a restart restores, and
// a slice that forgets to declare a key would otherwise drop a user's
// preference silently.
describe("persisted UI preferences", () => {
  it("persists exactly the view preferences and nothing transient", () => {
    expect(Object.keys(persistedUiState(useUi.getState())).sort()).toEqual([
      "accent",
      "autoCheckUpdates",
      "autoFetchEnabled",
      "autoFetchMinutes",
      "betaUpdates",
      "changesView",
      "collapsedNavGroupsByRepo",
      "collapsedNavSections",
      "collapsedRepoGroups",
      "collapsedStagingSections",
      "commitAvatarSeed",
      "commitAvatarStyle",
      "commitComposerMode",
      "commitDraftAgent",
      "conflictAutoNext",
      "conflictListCollapsed",
      "conflictView",
      "density",
      "diffMode",
      "diffWhitespace",
      "diffWholeFile",
      "fileListSort",
      "fileListView",
      "graphColumnWidths",
      "graphColumns",
      "graphDateShowTime",
      "graphDateWidthCustomized",
      "graphWidthsByRepo",
      "identityAvatarSeeds",
      "identityColors",
      "language",
      "lastUpdateCheckAt",
      "leftWidth",
      "navPinned",
      "navSidebarWidth",
      "navViewMode",
      "pinnedNavRefsByRepo",
      "prFilter",
      "repoGroups",
      "repoLabelsByIdentity",
      "rightPanelCollapsed",
      "rightWidth",
      "selectionView",
      "shortcutOverrides",
      "showCommitNodeIcons",
      "skippedUpdateVersion",
      "stagingGroupBy",
      "stagingOrder",
      "terminalBottomInset",
      "terminalExpanded",
      "terminalHeight",
      "terminalHorizontalLayout",
      "theme",
      "trackedOrder",
    ]);
  });
});

describe("changes view preference", () => {
  it("defaults to Staging area and survives a repo switch", () => {
    expect(useUi.getState().changesView).toBe("staging");
    useUi.getState().setChangesView("include");
    useUi.getState().onRepoSwitched();
    expect(useUi.getState().changesView).toBe("include");
    useUi.getState().setChangesView("staging");
  });

  it("drops the v2.4.0 saved Include default but keeps a later choice", () => {
    expect(migrateUiState({ changesView: "include", theme: "dark" }, 0)).toEqual({ theme: "dark" });
    expect(migrateUiState({ changesView: "include" }, 1)).toEqual({ changesView: "include" });
  });

  it("migrates the legacy 76px Date column default on v1 -> v2 hydration while preserving custom widths", () => {
    const { migrate, merge, version } = useUi.persist.getOptions();
    expect(version).toBe(2);
    const current = useUi.getState();

    const hydrate = (date: number, fromVersion: number) =>
      merge?.(
        migrate?.(
          {
            graphColumns: { ...DEFAULT_GRAPH_COLUMNS },
            graphColumnWidths: { branchTag: 140, author: 116, date, sha: 72 },
          },
          fromVersion,
        ),
        current,
      );

    const upgraded = hydrate(76, 1);
    expect(upgraded?.graphColumnWidths.date).toBe(DEFAULT_GRAPH_COLUMN_WIDTHS.date);
    expect(
      isDefaultGraphColumnPrefs(
        upgraded!.graphColumns,
        upgraded!.graphColumnWidths,
      ),
    ).toBe(true);

    // Distinct custom Date width from v1 survives hydration untouched.
    expect(hydrate(96, 1)?.graphColumnWidths.date).toBe(96);
    // An intentional 76px width saved at v2 is not overwritten on subsequent loads.
    expect(hydrate(76, 2)?.graphColumnWidths.date).toBe(76);
  });

  it("sanitizes graphDateShowTime on rehydrate", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();
    expect(merge?.({ graphDateShowTime: true }, current).graphDateShowTime).toBe(true);
    expect(merge?.({ graphDateShowTime: false }, current).graphDateShowTime).toBe(false);
    expect(merge?.({ graphDateShowTime: "yes" }, current).graphDateShowTime).toBe(false);
    expect(merge?.({}, current).graphDateShowTime).toBe(false);
  });
});

describe("diff mode preference", () => {
  it("defaults to unified, persists, and survives a repo switch", () => {
    try {
      expect(useUi.getState().diffMode).toBe("unified");

      useUi.getState().setDiffMode("split");
      expect(useUi.getState().diffMode).toBe("split");

      const { partialize } = useUi.persist.getOptions();
      expect(partialize?.(useUi.getState())).toMatchObject({ diffMode: "split" });

      useUi.getState().onRepoSwitched();
      expect(useUi.getState().diffMode).toBe("split");
    } finally {
      useUi.getState().setDiffMode("unified");
    }
  });

  it("sanitizes corrupt persisted values to the default layout on rehydrate", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();
    expect(merge?.({ diffMode: "split" }, current).diffMode).toBe("split");
    expect(merge?.({ diffMode: "unified" }, current).diffMode).toBe("unified");
    expect(merge?.({ diffMode: "invalid" }, current).diffMode).toBe("unified");
    expect(merge?.({ diffMode: 42 }, current).diffMode).toBe("unified");
    expect(merge?.({ diffMode: null }, current).diffMode).toBe("unified");
  });
});

describe("selection view preference", () => {
  it("defaults to merged, persists, and survives a repo switch", () => {
    try {
      expect(useUi.getState().selectionView).toBe("merged");

      useUi.getState().setSelectionView("range");
      expect(useUi.getState().selectionView).toBe("range");

      const { partialize } = useUi.persist.getOptions();
      expect(partialize?.(useUi.getState())).toMatchObject({ selectionView: "range" });

      useUi.getState().onRepoSwitched();
      expect(useUi.getState().selectionView).toBe("range");
    } finally {
      useUi.getState().setSelectionView("merged");
    }
  });

  it("sanitizes corrupt persisted values to merged on rehydrate", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();
    expect(merge?.({ selectionView: "range" }, current).selectionView).toBe("range");
    expect(merge?.({ selectionView: "merged" }, current).selectionView).toBe("merged");
    expect(merge?.({ selectionView: "invalid" }, current).selectionView).toBe("merged");
    expect(merge?.({ selectionView: 42 }, current).selectionView).toBe("merged");
    expect(merge?.({ selectionView: null }, current).selectionView).toBe("merged");
  });
});

describe("language preference", () => {
  it("defaults to system, persists, survives repo switches, and sanitizes corrupt values on rehydrate", () => {
    try {
      expect(useUi.getState().language).toBe("system");

      useUi.getState().setLanguage("zh-CN");
      expect(useUi.getState().language).toBe("zh-CN");

      const { partialize, merge } = useUi.persist.getOptions();
      expect(partialize?.(useUi.getState())).toMatchObject({ language: "zh-CN" });

      useUi.getState().onRepoSwitched();
      expect(useUi.getState().language).toBe("zh-CN");

      const current = useUi.getState();
      expect(merge?.({ language: "zh-CN" }, current).language).toBe("zh-CN");
      expect(merge?.({ language: "en" }, current).language).toBe("en");
      expect(merge?.({ language: "system" }, current).language).toBe("system");
      expect(merge?.({ language: "xx-INVALID" }, current).language).toBe("system");
      expect(merge?.({ language: 42 }, current).language).toBe("system");
      expect(merge?.({ language: null }, current).language).toBe("system");
    } finally {
      useUi.getState().setLanguage("system");
    }
  });

  it("raises subsequent error toasts and recovery actions in the active locale", async () => {
    useNotifications.setState({ toasts: [] });
    await applyLocale("zh-CN");

    useUi.getState().showToast(
      {
        kind: "auth",
        code: "credentialsMissing",
        message: "fatal: could not read Password for 'https://octo@github.com': terminal prompts disabled",
      },
      "error",
    );
    useUi.getState().showToast(
      { kind: "indexLock", message: "fatal: Unable to create '/repo/.git/index.lock': File exists." },
      "error",
      { repoPath: "/repo", retry: () => {} },
    );

    const toasts = useNotifications.getState().toasts;
    const authToast = toasts[toasts.length - 2];
    const lockToast = toasts[toasts.length - 1];
    expect(authToast?.title).toContain("凭据");
    expect(authToast?.actions?.map((a) => a.label)).toEqual(["修复认证…"]);
    expect(lockToast?.title).toContain("锁文件");
    expect(lockToast?.actions?.map((a) => a.label)).toEqual(["移除锁并重试"]);
    useNotifications.setState({ toasts: [] });
  });
});

// overlayOpen is the third composition in this file (GL-377): each slice that
// owns a keyboard-owning layer names it beside the state, and the facade ORs
// them. One case per contributing slice so a dropped helper fails here rather
// than silently returning false (app-wide shortcuts would keep firing).
describe("overlayOpen — per-slice keyboard-owning layers (GL-377)", () => {
  afterEach(() => {
    // Settings and sign-in survive onRepoSwitched (by design); close them so a
    // leftover layer cannot make the next case pass without its own predicate.
    useUi.setState({
      settingsOpen: false,
      githubSignin: null,
      providerOauthSignin: null,
    });
  });

  it("sees an open menu", () => {
    expect(overlayOpen(useUi.getState())).toBe(false);
    useUi.getState().openMenu({ kind: MenuKind.Commit, state: { x: 0, y: 0, sha: "abc", shortSha: "abc" } });
    expect(overlayOpen(useUi.getState())).toBe(true);
  });

  it("sees a dialog", () => {
    expect(overlayOpen(useUi.getState())).toBe(false);
    useUi.getState().requestConfirm({ title: "Sure?", onConfirm: () => {} });
    expect(overlayOpen(useUi.getState())).toBe(true);
  });

  it("sees a repo-scoped window", () => {
    expect(overlayOpen(useUi.getState())).toBe(false);
    useUi.getState().openOnboarding();
    expect(overlayOpen(useUi.getState())).toBe(true);
  });

  it("sees the navigator overlay whenever navOpen is true and stands down when only docked", () => {
    useUi.setState({ navPinned: true, navOpen: false });
    expect(overlayOpen(useUi.getState())).toBe(false);
    useUi.getState().openNav();
    expect(overlayOpen(useUi.getState())).toBe(true);
    useUi.setState({ navPinned: false, navOpen: false });
  });

  it("sees the global Settings modal", () => {
    expect(overlayOpen(useUi.getState())).toBe(false);
    useUi.getState().openSettings();
    expect(overlayOpen(useUi.getState())).toBe(true);
  });

  it("sees the create-PR form", () => {
    expect(overlayOpen(useUi.getState())).toBe(false);
    useUi.getState().openCreatePr();
    expect(overlayOpen(useUi.getState())).toBe(true);
  });

  it("sees the hand-to-agent composer", () => {
    expect(overlayOpen(useUi.getState())).toBe(false);
    useUi.getState().openAgentMessage(["work"], "main");
    expect(overlayOpen(useUi.getState())).toBe(true);
  });
});

// The one definition of "this was bound to the repo that just left" (GL-358).
// It used to be written five times — here, and as hand-picked `close*()` calls
// in repoLifecycleActions, repoTabActions and two places in repoMissing — so a
// "dialog survives a repo switch" bug could live in any of them.
describe("onRepoSwitched — the repo-switch reset contract", () => {
  const openEverythingRepoBound = () =>
    useUi.setState({
      leftTab: "changes",
      rightTab: "files",
      changesAll: true,
      stackedReview: { kind: "commit", oid: "abc", title: "old repo commit" },
      navOpen: true,
      draggingFrom: { name: "feature", kind: "local" },
      menu: { kind: MenuKind.Context, state: { x: 0, y: 0, branch: "feature", isCurrent: false } },
      repoSettingsOpen: true,
      createBranchOpen: true,
      createBranchStart: "main",
      createBranchName: "draft",
      createPrOpen: true,
      createPrHead: "feature",
      onboardingOpen: true,
      recoveryOpen: true,
      confirm: { title: "Delete?", onConfirm: () => {} },
      prompt: { title: "Rename", onSubmit: () => {} },
      editCommitMessage: { defaultValue: "msg", onSubmit: () => {} },
      deleteWorktree: { branch: "feature", worktreePath: "/work/feature" },
      removeDetached: { targets: [] },
      reviewNotes: [
        {
          id: "n1",
          surface: "review",
          file: "a.ts",
          side: "R",
          line: 1,
          fromRef: "R1",
          toRef: "R1",
          lineRef: "R1",
          code: "x",
          body: "note",
        },
      ],
      agentMessageOpen: true,
      agentMessageSurfaces: ["review"],
      agentMessageBranch: "feature",
      aiActions: { kind: AiActionScopeKind.CommitsWithWorking, commits: ["abc"] },
      histSearchOpen: true,
      histQuery: "fix",
      histFilter: "merges",
      commitMsg: "half-typed message",
      terminalExpanded: true,
    });

  it("clears every repo-bound field in one call", () => {
    openEverythingRepoBound();
    const before = useUi.getState().createPrGeneration;

    useUi.getState().onRepoSwitched();

    const s = useUi.getState();
    expect(s.leftTab).toBe("history");
    expect(s.rightTab).toBe("details");
    expect(s.changesAll).toBe(false);
    expect(s.stackedReview).toBeNull();
    expect(s.navOpen).toBe(false);
    expect(s.draggingFrom).toBeNull();
    expect(s.menu).toBeNull();
    expect(s.repoSettingsOpen).toBe(false);
    expect(s.createBranchOpen).toBe(false);
    expect(s.createBranchStart).toBeNull();
    expect(s.createBranchName).toBeNull();
    expect(s.createPrOpen).toBe(false);
    expect(s.createPrHead).toBeNull();
    expect(s.onboardingOpen).toBe(false);
    expect(s.recoveryOpen).toBe(false);
    expect(s.confirm).toBeNull();
    expect(s.prompt).toBeNull();
    expect(s.editCommitMessage).toBeNull();
    expect(s.deleteWorktree).toBeNull();
    expect(s.removeDetached).toBeNull();
    expect(s.reviewNotes).toEqual([]);
    expect(s.agentMessageOpen).toBe(false);
    expect(s.agentMessageSurfaces).toEqual([]);
    expect(s.agentMessageBranch).toBeNull();
    expect(s.aiActions).toBeNull();
    expect(s.histSearchOpen).toBe(false);
    expect(s.histQuery).toBe("");
    expect(s.histFilter).toBe("all");
    expect(s.commitMsg).toBe("");
    expect(s.terminalExpanded).toBe(false);
    // The create-PR form advances rather than resets, so a submission deferred
    // by the old instance cannot close the next one.
    expect(s.createPrGeneration).toBe(before + 1);
  });

  it("keeps a running hand-off, which switches repos on purpose", () => {
    const handoff = { branch: "feature", sourcePath: "/work/feature", sourceChanges: 0 };
    useUi.setState({ handoff, handoffRunning: true });

    useUi.getState().onRepoSwitched();

    // Its own success path routes through loadRepo(destination); closing it
    // there would drop the result screen mid-move (GL-105).
    expect(useUi.getState().handoff).toEqual(handoff);
  });

  it("drops even a running hand-off when its worktree is what went away", () => {
    useUi.setState({
      handoff: { branch: "feature", sourcePath: "/work/feature", sourceChanges: 0 },
      handoffRunning: true,
    });

    useUi.getState().onRepoSwitched({ dropRunningHandoff: true });

    expect(useUi.getState().handoff).toBeNull();
    // The dialog goes, the flag stays: the move is still running and must report
    // via toast, and `handoffRunning` is what tells loadRepo's cleanup a
    // hand-off's own destination switch from a genuine one (GL-105).
    expect(useUi.getState().handoffRunning).toBe(true);
  });
});

describe("the single menu slot (GL-363)", () => {
  const contextState = { x: 1, y: 2, branch: "feature", isCurrent: false };
  const fileState = { kind: FileMenuKind.Committed, x: 3, y: 4, path: "a.ts" };

  it("opening any menu replaces the one already open", () => {
    useUi.getState().openMenu({ kind: MenuKind.Context, state: contextState });
    expect(contextMenuOf(useUi.getState())).toEqual(contextState);

    useUi.getState().openMenu({ kind: MenuKind.File, state: fileState });
    expect(contextMenuOf(useUi.getState())).toBeNull();
    expect(fileMenuOf(useUi.getState())).toEqual(fileState);
  });

  it("only the drag-drop action menu clears draggingFrom", () => {
    const drag = { name: "feature", kind: "local" } as const;

    useUi.setState({ draggingFrom: drag });
    useUi.getState().openMenu({ kind: MenuKind.Context, state: contextState });
    expect(useUi.getState().draggingFrom).toEqual(drag);

    useUi.getState().openMenu({
      kind: MenuKind.Action,
      state: { x: 1, y: 2, from: drag, to: { kind: "local", name: "main" } },
    });
    expect(useUi.getState().draggingFrom).toBeNull();
    expect(actionMenuOf(useUi.getState())).not.toBeNull();
  });

  it("overlayOpen sees an open menu, and modal openers close it", () => {
    useUi.getState().openMenu({ kind: MenuKind.Commit, state: { x: 0, y: 0, sha: "abc", shortSha: "abc" } });
    expect(overlayOpen(useUi.getState())).toBe(true);

    // A representative modal opener: the menu under it must not survive.
    useUi.getState().requestConfirm({ title: "Sure?", onConfirm: () => {} });
    expect(useUi.getState().menu).toBeNull();
    expect(overlayOpen(useUi.getState())).toBe(true); // the confirm now holds it
    useUi.getState().closeConfirm();
    expect(overlayOpen(useUi.getState())).toBe(false);
  });

  it("openAiActions closes the menu and overlayOpen sees the dialog", () => {
    useUi.getState().openMenu({ kind: MenuKind.Commit, state: { x: 0, y: 0, sha: "abc", shortSha: "abc" } });
    useUi.getState().openAiActions({ kind: AiActionScopeKind.Commits, commits: ["abc"] });
    expect(useUi.getState().menu).toBeNull();
    expect(useUi.getState().aiActions).toEqual({ kind: AiActionScopeKind.Commits, commits: ["abc"] });
    expect(overlayOpen(useUi.getState())).toBe(true);
    useUi.getState().closeAiActions();
    expect(overlayOpen(useUi.getState())).toBe(false);
  });

  it("selectors narrow by kind and keep reference identity while open", () => {
    useUi.getState().openMenu({ kind: MenuKind.Commit, state: { x: 0, y: 0, sha: "abc", shortSha: "abc" } });
    const s = useUi.getState();
    expect(commitMenuOf(s)).toBe(s.menu && s.menu.state); // same object, no clone
    expect(fileMenuOf(s)).toBeNull();
    expect(contextMenuOf(s)).toBeNull();
  });

  it("inline stash rename replaces an active rename, survives closeOverlays, and clears on repo switch", () => {
    expect(useUi.getState().renamingStash).toBeNull();

    useUi.getState().startStashRename("oid-1", "graph");
    expect(useUi.getState().renamingStash).toEqual({ oid: "oid-1", surface: "graph" });

    useUi.getState().startStashRename("oid-2", "navigator");
    expect(useUi.getState().renamingStash).toEqual({ oid: "oid-2", surface: "navigator" });

    useUi.getState().openMenu({ kind: MenuKind.Stash, state: { x: 0, y: 0, oid: "oid-2", message: "On main: x" } });
    useUi.getState().closeOverlays();
    expect(useUi.getState().menu).toBeNull();
    expect(useUi.getState().renamingStash).toEqual({ oid: "oid-2", surface: "navigator" });

    useUi.getState().onRepoSwitched();
    expect(useUi.getState().renamingStash).toBeNull();

    useUi.getState().startStashRename("oid-3");
    expect(useUi.getState().renamingStash).toEqual({ oid: "oid-3", surface: "graph" });
    useUi.getState().endStashRename();
    expect(useUi.getState().renamingStash).toBeNull();
  });
});

describe("settings return target (settings-cross-navigation)", () => {
  const from = { repoPath: "/w/cadence", repoName: "Siomkin/Cadence", remote: "origin", accountIdsBefore: ["a"] };

  beforeEach(() => {
    useUi.setState({ settingsOpen: false, settingsReturn: null, repoSettingsBindHint: null, repoSettingsOpen: false });
  });

  it("openAccountsSettings records where it came from", () => {
    useUi.getState().openAccountsSettings("github", undefined, from);
    expect(useUi.getState()).toMatchObject({ settingsOpen: true, settingsTab: "accounts", settingsReturn: from });
  });

  it("closing App settings drops the return target", () => {
    useUi.getState().openAccountsSettings("github", undefined, from);
    useUi.getState().closeSettings();
    expect(useUi.getState().settingsReturn).toBeNull();
    expect(useUi.getState().repoSettingsOpen).toBe(false);
  });

  it("returnToRepoSettings reopens Remotes and hands over the bind hint", () => {
    useUi.getState().openAccountsSettings("github", undefined, from);
    useUi.getState().returnToRepoSettings();
    expect(useUi.getState()).toMatchObject({
      settingsOpen: false,
      settingsReturn: null,
      repoSettingsOpen: true,
      repoSettingsSection: "remotes",
      repoSettingsBindHint: from,
    });
  });

  it("the return target and bind hint are never persisted", () => {
    useUi.getState().openAccountsSettings("github", undefined, from);
    const saved = persistedUiState(useUi.getState()) as Record<string, unknown>;
    expect(saved).not.toHaveProperty("settingsReturn");
    expect(saved).not.toHaveProperty("repoSettingsBindHint");
  });
});

describe("navigator view mode and collapsed prefix groups", () => {
  const openRepoAt = (path: string) =>
    useRepo.setState({
      summary: {
        path,
        workdir: path,
        headBranch: "main",
        headOid: "a",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
    });

  afterEach(() => {
    useUi.setState({
      navViewMode: NavViewMode.Tree,
      collapsedNavGroupsByRepo: {},
    });
  });

  it("defaults navViewMode to Tree, persists changes, survives repo switches, and sanitizes corrupt storage", () => {
    expect(useUi.getInitialState().navViewMode).toBe(NavViewMode.Tree);
    expect(useUi.getState().navViewMode).toBe(NavViewMode.Tree);

    useUi.getState().setNavViewMode(NavViewMode.Flat);
    expect(useUi.getState().navViewMode).toBe(NavViewMode.Flat);

    const { partialize, merge } = useUi.persist.getOptions();
    expect(partialize?.(useUi.getState())).toMatchObject({ navViewMode: NavViewMode.Flat });

    useUi.getState().onRepoSwitched();
    expect(useUi.getState().navViewMode).toBe(NavViewMode.Flat);

    useUi.getState().setNavViewMode("grid" as never);
    expect(useUi.getState().navViewMode).toBe(NavViewMode.Tree);

    const current = useUi.getState();
    expect(merge?.({ navViewMode: NavViewMode.Flat }, current).navViewMode).toBe(NavViewMode.Flat);
    expect(merge?.({ navViewMode: NavViewMode.Tree }, current).navViewMode).toBe(NavViewMode.Tree);
    expect(merge?.({ navViewMode: "grid" }, current).navViewMode).toBe(NavViewMode.Tree);
    expect(merge?.({ navViewMode: 42 }, current).navViewMode).toBe(NavViewMode.Tree);
    expect(merge?.({ navViewMode: null }, current).navViewMode).toBe(NavViewMode.Tree);
    expect(merge?.({}, current).navViewMode).toBe(NavViewMode.Tree);
    expect(sanitizeNavViewMode("invalid")).toBe(NavViewMode.Tree);
    expect(sanitizeNavViewMode(NavViewMode.Flat)).toBe(NavViewMode.Flat);
  });

  it("toggles collapsed prefix groups per repository and section, no-ops without an open repo, and persists", () => {
    // No repo open: no-op.
    useUi.getState().toggleNavGroup("local|feature");
    expect(useUi.getState().collapsedNavGroupsByRepo).toEqual({});

    openRepoAt("/repoA");
    useUi.getState().toggleNavGroup("local|feature");
    expect(useUi.getState().collapsedNavGroupsByRepo).toEqual({
      "/repoA": { "local|feature": true },
    });

    // Separate section in the same repo stays independent.
    useUi.getState().toggleNavGroup("tag|feature");
    expect(useUi.getState().collapsedNavGroupsByRepo["/repoA"]).toEqual({
      "local|feature": true,
      "tag|feature": true,
    });

    // Separate repository stays independent and survives repo switches.
    openRepoAt("/repoB");
    useUi.getState().onRepoSwitched();
    useUi.getState().toggleNavGroup("local|hotfix");
    expect(useUi.getState().collapsedNavGroupsByRepo).toEqual({
      "/repoA": { "local|feature": true, "tag|feature": true },
      "/repoB": { "local|hotfix": true },
    });

    const { partialize } = useUi.persist.getOptions();
    expect(partialize?.(useUi.getState())).toMatchObject({
      collapsedNavGroupsByRepo: {
        "/repoA": { "local|feature": true, "tag|feature": true },
        "/repoB": { "local|hotfix": true },
      },
    });

    // Toggling again expands the group.
    useUi.getState().toggleNavGroup("local|hotfix");
    expect(useUi.getState().collapsedNavGroupsByRepo["/repoB"]).toEqual({});
  });

  it("sanitizes corrupt collapsedNavGroupsByRepo payloads during persist merge", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();

    expect(merge?.({ collapsedNavGroupsByRepo: null }, current).collapsedNavGroupsByRepo).toEqual({});
    expect(merge?.({ collapsedNavGroupsByRepo: "bad" }, current).collapsedNavGroupsByRepo).toEqual({});
    expect(merge?.({ collapsedNavGroupsByRepo: ["local|feature"] }, current).collapsedNavGroupsByRepo).toEqual({});

    const cleaned = merge?.(
      {
        collapsedNavGroupsByRepo: {
          "": { "local|ignored": true },
          "/bad-array": ["local|feature"],
          "/bad-null": null,
          "/all-false": { "local|feature": false, "tag|v1": "yes" },
          "/repoA": {
            "local|feature": true,
            "local|release/v1.2": true,
            "": true,
            "local|bad": false,
            "local|num": 1,
          },
        },
      },
      current,
    ).collapsedNavGroupsByRepo;

    expect(cleaned).toEqual({
      "/repoA": {
        "local|feature": true,
        "local|release/v1.2": true,
      },
    });
    expect(sanitizeCollapsedNavGroups(undefined)).toEqual({});
  });
});

describe("keyboard shortcut overrides persistence", () => {
  it("persists, survives repo switches, and sanitizes corrupt overrides on rehydrate", () => {
    try {
      const expected = { [ShortcutId.Push]: { mod: true, alt: true, code: "KeyP" }, [ShortcutId.Pull]: null };
      useUi.getState().setShortcutOverride(ShortcutId.Push, { mod: true, alt: true, code: "KeyP" }, true, ShortcutId.Pull);
      const { partialize, merge } = useUi.persist.getOptions();
      expect(partialize?.(useUi.getState())).toMatchObject({ shortcutOverrides: expected });
      useUi.getState().onRepoSwitched();
      expect(useUi.getState().shortcutOverrides).toEqual(expected);
      const current = useUi.getState();
      expect(merge?.({ shortcutOverrides: null as never }, current).shortcutOverrides).toEqual({});
      const corrupt = { unknownKey: { mod: true, code: "KeyZ" }, [ShortcutId.EditorSave]: { mod: true, code: "KeyX" }, [ShortcutId.Stash]: { code: "" }, ...expected };
      expect(merge?.({ shortcutOverrides: corrupt as never }, current).shortcutOverrides).toEqual(expected);
    } finally {
      useUi.getState().resetAllShortcutOverrides();
    }
  });
});
