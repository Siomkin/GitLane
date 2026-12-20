// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import {
  ChangesView,
  FileListSort,
  FileListView,
  StagingGroupBy,
  StagingOrder,
  StagingSection,
  TrackedOrder,
} from "@/lib/ui";
import {
  persistedUiState,
  sanitizeChangesView,
  sanitizeCollapsedStagingSections,
  sanitizeFileListSort,
  sanitizeFileListView,
  sanitizeStagingGroupBy,
  sanitizeStagingOrder,
  sanitizeTrackedOrder,
  useUi,
} from "@/store/ui";

describe("commit avatar preferences persistence", () => {
  afterEach(() => {
    useUi.setState({
      commitAvatarStyle: "initials",
      commitAvatarSeed: "",
      identityAvatarSeeds: {},
    });
  });

  it("defaults to initials with empty seeds and persists across restarts and repo switches", () => {
    expect(useUi.getState().commitAvatarStyle).toBe("initials");
    expect(useUi.getState().commitAvatarSeed).toBe("");
    expect(useUi.getState().identityAvatarSeeds).toEqual({});

    useUi.getState().setCommitAvatarStyle("thumbs");
    useUi.getState().setCommitAvatarSeed("team-a");
    useUi.getState().setIdentityAvatarSeed(" Alice@Example.COM ", " my-look ");

    expect(useUi.getState().commitAvatarStyle).toBe("thumbs");
    expect(useUi.getState().commitAvatarSeed).toBe("team-a");
    expect(useUi.getState().identityAvatarSeeds).toEqual({
      "alice@example.com": "my-look",
    });

    const persisted = persistedUiState(useUi.getState());
    expect(persisted).toMatchObject({
      commitAvatarStyle: "thumbs",
      commitAvatarSeed: "team-a",
      identityAvatarSeeds: { "alice@example.com": "my-look" },
    });

    useUi.getState().onRepoSwitched();
    expect(useUi.getState().commitAvatarStyle).toBe("thumbs");
    expect(useUi.getState().commitAvatarSeed).toBe("team-a");
    expect(useUi.getState().identityAvatarSeeds).toEqual({
      "alice@example.com": "my-look",
    });

    // Clearing via null or whitespace removes the per-identity entry.
    useUi.getState().setIdentityAvatarSeed("alice@example.com", "   ");
    expect(useUi.getState().identityAvatarSeeds).toEqual({});
    useUi.getState().setIdentityAvatarSeed("bob@example.com", "seed-b");
    useUi.getState().setIdentityAvatarSeed("BOB@example.com", null);
    expect(useUi.getState().identityAvatarSeeds).toEqual({});
  });

  it("sanitizes corrupt persisted commit avatar preferences during merge", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();

    const cleaned = merge?.(
      {
        commitAvatarStyle: "unknown-style" as never,
        commitAvatarSeed: 42 as never,
        identityAvatarSeeds: {
          " Alice@Example.com ": "  ok ",
          "bob@example.com": "   ",
          "carol@example.com": 123 as never,
        },
      },
      current,
    );

    expect(cleaned?.commitAvatarStyle).toBe("initials");
    expect(cleaned?.commitAvatarSeed).toBe("");
    expect(cleaned?.identityAvatarSeeds).toEqual({
      "alice@example.com": "ok",
    });
  });
});

describe("working-changes display preferences", () => {
  afterEach(() => {
    useUi.setState({
      fileListView: FileListView.Path,
      changesView: ChangesView.Staging,
      fileListSort: FileListSort.Path,
      stagingGroupBy: StagingGroupBy.StagedUnstaged,
      stagingOrder: StagingOrder.UnstagedFirst,
      trackedOrder: TrackedOrder.TrackedFirst,
      collapsedStagingSections: {},
    });
  });

  it("updates, toggles, persists, and survives repo switches", () => {
    const s = useUi.getState();
    s.setFileListView(FileListView.Tree);
    s.setChangesView(ChangesView.Include);
    s.setFileListSort(FileListSort.Name);
    s.setStagingGroupBy(StagingGroupBy.TrackedUntracked);
    s.setStagingOrder(StagingOrder.StagedFirst);
    s.setTrackedOrder(TrackedOrder.UntrackedFirst);
    s.toggleStagingSection(StagingSection.Staged);
    s.toggleStagingSection(StagingSection.Tracked);
    // Toggling an already-collapsed section expands (deletes) it.
    s.toggleStagingSection(StagingSection.Staged);

    // No-op re-selection keeps state reference unchanged.
    const before = useUi.getState();
    before.setFileListView(FileListView.Tree);
    before.setChangesView(ChangesView.Include);
    before.setFileListSort(FileListSort.Name);
    before.setStagingGroupBy(StagingGroupBy.TrackedUntracked);
    before.setStagingOrder(StagingOrder.StagedFirst);
    before.setTrackedOrder(TrackedOrder.UntrackedFirst);
    expect(useUi.getState()).toBe(before);

    expect(persistedUiState(useUi.getState())).toMatchObject({
      fileListView: FileListView.Tree,
      changesView: ChangesView.Include,
      fileListSort: FileListSort.Name,
      stagingGroupBy: StagingGroupBy.TrackedUntracked,
      stagingOrder: StagingOrder.StagedFirst,
      trackedOrder: TrackedOrder.UntrackedFirst,
      collapsedStagingSections: { tracked: true },
    });

    useUi.getState().onRepoSwitched();
    expect(useUi.getState()).toMatchObject({
      fileListView: FileListView.Tree,
      changesView: ChangesView.Include,
      fileListSort: FileListSort.Name,
      stagingGroupBy: StagingGroupBy.TrackedUntracked,
      stagingOrder: StagingOrder.StagedFirst,
      trackedOrder: TrackedOrder.UntrackedFirst,
      collapsedStagingSections: { tracked: true },
    });
  });

  it("sanitizes invalid values to safe defaults", () => {
    expect(sanitizeFileListView(FileListView.Tree)).toBe(FileListView.Tree);
    expect(sanitizeFileListView("bad")).toBe(FileListView.Path);
    expect(sanitizeChangesView(ChangesView.Include)).toBe(ChangesView.Include);
    expect(sanitizeChangesView("bad")).toBe(ChangesView.Staging);
    expect(sanitizeFileListSort(FileListSort.Name)).toBe(FileListSort.Name);
    expect(sanitizeFileListSort(42)).toBe(FileListSort.Path);
    expect(sanitizeStagingGroupBy(StagingGroupBy.TrackedUntracked)).toBe(StagingGroupBy.TrackedUntracked);
    expect(sanitizeStagingGroupBy(null)).toBe(StagingGroupBy.StagedUnstaged);
    expect(sanitizeStagingOrder(StagingOrder.StagedFirst)).toBe(StagingOrder.StagedFirst);
    expect(sanitizeStagingOrder("bad")).toBe(StagingOrder.UnstagedFirst);
    expect(sanitizeTrackedOrder(TrackedOrder.UntrackedFirst)).toBe(TrackedOrder.UntrackedFirst);
    expect(sanitizeTrackedOrder("bad")).toBe(TrackedOrder.TrackedFirst);

    expect(sanitizeCollapsedStagingSections(null)).toEqual({});
    expect(sanitizeCollapsedStagingSections(["unstaged"])).toEqual({});
    expect(
      sanitizeCollapsedStagingSections({
        unstaged: true,
        staged: false,
        tracked: "true",
        untracked: true,
        other: true,
      }),
    ).toEqual({ unstaged: true, untracked: true });

    // Setters also sanitize corrupt runtime inputs.
    useUi.getState().setFileListView("invalid" as never);
    useUi.getState().setChangesView("invalid" as never);
    useUi.getState().setFileListSort("invalid" as never);
    useUi.getState().setStagingGroupBy("invalid" as never);
    useUi.getState().setStagingOrder("invalid" as never);
    useUi.getState().setTrackedOrder("invalid" as never);
    expect(useUi.getState()).toMatchObject({
      fileListView: FileListView.Path,
      changesView: ChangesView.Staging,
      fileListSort: FileListSort.Path,
      stagingGroupBy: StagingGroupBy.StagedUnstaged,
      stagingOrder: StagingOrder.UnstagedFirst,
      trackedOrder: TrackedOrder.TrackedFirst,
    });
  });

  it("sanitizes corrupt working-changes display preferences during merge", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();
    const corrupt = merge?.(
      {
        fileListView: "grid",
        changesView: "merged",
        fileListSort: "size",
        stagingGroupBy: "author",
        stagingOrder: "reverse",
        trackedOrder: "alpha",
        collapsedStagingSections: { unstaged: "yes", unknown: true, staged: true },
      },
      current,
    );
    expect(corrupt).toMatchObject({
      fileListView: FileListView.Path,
      changesView: ChangesView.Staging,
      fileListSort: FileListSort.Path,
      stagingGroupBy: StagingGroupBy.StagedUnstaged,
      stagingOrder: StagingOrder.UnstagedFirst,
      trackedOrder: TrackedOrder.TrackedFirst,
      collapsedStagingSections: { staged: true },
    });
    expect(
      merge?.({ collapsedStagingSections: ["unstaged"] }, current).collapsedStagingSections,
    ).toEqual({});
    expect(merge?.({ collapsedStagingSections: null }, current).collapsedStagingSections).toEqual({});
  });
});
