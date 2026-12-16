import { describe, it, expect } from "vitest";
import { RefKind, type RefLabel } from "@/lib/api";
import {
  DEFAULT_COLUMN_MAX_VISIBLE,
  DEFAULT_INLINE_MAX_VISIBLE,
  NARROW_INLINE_MAX_VISIBLE,
  remoteBase,
  buildClusterItems,
  clusterItemKey,
  isCurrentRef,
  columnMaxVisibleForWidth,
  inlineMaxVisibleForWidth,
  canExpandGroupInline,
  partitionClusterDisplay,
  groupClusterSections,
} from "./refCluster";

const r = (name: string, kind: RefLabel["kind"]): RefLabel => ({ name, kind });
const wt = (name: string) => ({ name, path: `/work/${name}`, isMain: false, dirty: false });

describe("remoteBase", () => {
  it("strips the remote name, keeping nested branch paths", () => {
    expect(remoteBase("origin/develop")).toBe("develop");
    expect(remoteBase("origin/feature/x")).toBe("feature/x");
    expect(remoteBase("develop")).toBe("develop");
  });
});

describe("buildClusterItems", () => {
  it("groups a local branch with its same-name remote", () => {
    const items = buildClusterItems([r("develop", "branch"), r("origin/develop", "remote")], "develop");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: "group", base: "develop" });
    if (items[0].type === "group") {
      expect(items[0].local.name).toBe("develop");
      expect(items[0].remotes.map((x) => x.name)).toEqual(["origin/develop"]);
    }
  });

  it("groups multiple remotes of the same name into one item", () => {
    const items = buildClusterItems(
      [r("develop", "branch"), r("origin/develop", "remote"), r("upstream/develop", "remote")],
      null,
    );
    expect(items).toHaveLength(1);
    if (items[0].type === "group") expect(items[0].remotes).toHaveLength(2);
    else throw new Error("expected a group");
  });

  it("leaves a local-only branch and an unmatched remote as separate singles", () => {
    const items = buildClusterItems([r("feature", "branch"), r("origin/other", "remote")], null);
    expect(items.map((i) => i.type)).toEqual(["single", "single"]);
  });

  it("does not group a remote that has no local counterpart", () => {
    const items = buildClusterItems([r("origin/develop", "remote")], null);
    expect(items).toHaveLength(1);
    expect(items[0].type).toBe("single");
  });

  it("orders the current branch's group first and tags last", () => {
    const items = buildClusterItems(
      [r("v1.0", "tag"), r("origin/main", "remote"), r("main", "branch")],
      "main",
    );
    expect(items[0]).toMatchObject({ type: "group", base: "main" });
    expect(items[items.length - 1]).toMatchObject({ type: "single", ref: { kind: "tag" } });
  });

  it("never ranks a tag named like the checked-out branch as current", () => {
    const items = buildClusterItems([r("v1.2", "tag"), r("feature", "branch")], "v1.2");
    expect(items[0]).toMatchObject({ type: "single", ref: { kind: "branch" } });
    expect(isCurrentRef(r("v1.2", "tag"), "v1.2")).toBe(false);
    expect(isCurrentRef(r("v1.2", "branch"), "v1.2")).toBe(true);
  });

  it("ignores HEAD pseudo-refs when grouping", () => {
    const items = buildClusterItems(
      [r("develop", "head"), r("develop", "branch"), r("origin/develop", "remote")],
      "develop",
    );
    expect(items).toHaveLength(1);
    expect(items[0].type).toBe("group");
  });

  it("returns a fresh empty array so caller mutation cannot leak across calls", () => {
    const first = buildClusterItems([], null);
    first.push({ type: "single", ref: r("leaked", "branch") });
    expect(buildClusterItems([], null)).toEqual([]);
  });
});

describe("clusterItemKey", () => {
  it.each([
    [
      {
        type: "group" as const,
        base: "main",
        local: r("main", RefKind.Branch),
        remotes: [r("origin/main", RefKind.Remote)],
      },
      "group:main",
    ],
    [{ type: "single" as const, ref: r("feature", RefKind.Branch) }, "branch:feature"],
    [{ type: "single" as const, ref: r("origin/dev", RefKind.Remote) }, "remote:origin/dev"],
    [{ type: "single" as const, ref: r("v2.10.0", RefKind.Tag) }, "tag:v2.10.0"],
  ])("formats stable React key %s -> %s", (item, expected) => {
    expect(clusterItemKey(item)).toBe(expected);
  });
});

describe("columnMaxVisibleForWidth", () => {
  it.each([
    [88, 1],
    [140, 1],
    [179, 1],
    [180, DEFAULT_COLUMN_MAX_VISIBLE],
    [220, DEFAULT_COLUMN_MAX_VISIBLE],
    [279, DEFAULT_COLUMN_MAX_VISIBLE],
    [280, DEFAULT_INLINE_MAX_VISIBLE],
    [320, DEFAULT_INLINE_MAX_VISIBLE],
  ])("maps width %ipx to cap %i", (width, expected) => {
    expect(columnMaxVisibleForWidth(width)).toBe(expected);
  });
});

describe("inlineMaxVisibleForWidth", () => {
  it.each([
    [240, NARROW_INLINE_MAX_VISIBLE],
    [319, NARROW_INLINE_MAX_VISIBLE],
    [320, DEFAULT_INLINE_MAX_VISIBLE],
    [480, DEFAULT_INLINE_MAX_VISIBLE],
    [undefined, DEFAULT_INLINE_MAX_VISIBLE],
  ])("maps message width %s to inline cap %i", (width, expected) => {
    expect(inlineMaxVisibleForWidth(width)).toBe(expected);
  });
});

describe("partitionClusterDisplay", () => {
  it("returns an empty partition when there are no refs, detached HEAD, or worktrees", () => {
    expect(
      partitionClusterDisplay({
        isDetachedHead: false,
        items: [],
        detachedWorktrees: [],
        maxVisible: 3,
      }),
    ).toEqual({
      showDetachedHead: false,
      visibleItems: [],
      visibleWorktrees: [],
      inlineExpandedBase: null,
      overflowCount: 0,
      totalCount: 0,
    });
  });

  const priorityItems = buildClusterItems(
    [
      r("v1.0", RefKind.Tag),
      r("origin/dev", RefKind.Remote),
      r("feature", RefKind.Branch),
      r("main", RefKind.Branch),
    ],
    "main",
  );

  it.each([
    { maxVisible: 1, count: 1, visible: 1, overflow: 0 },
    { maxVisible: 1, count: 2, visible: 1, overflow: 1 },
    { maxVisible: 2, count: 2, visible: 2, overflow: 0 },
    { maxVisible: 2, count: 3, visible: 1, overflow: 2 },
    { maxVisible: 3, count: 3, visible: 3, overflow: 0 },
    { maxVisible: 3, count: 4, visible: 2, overflow: 2 },
    { maxVisible: 0, count: 3, visible: 1, overflow: 2 },
  ])(
    "cap=$maxVisible with $count item(s) keeps $visible highest-priority pill(s) and overflow=$overflow",
    ({ maxVisible, count, visible, overflow }) => {
      const slice = priorityItems.slice(0, count);
      const res = partitionClusterDisplay({
        isDetachedHead: false,
        items: slice,
        detachedWorktrees: [],
        maxVisible,
      });
      expect(res.visibleItems).toEqual(slice.slice(0, visible));
      expect(res.overflowCount).toBe(overflow);
      expect(res.totalCount).toBe(count);
      expect(res.inlineExpandedBase).toBeNull();
    },
  );

  const fullPriorityItems = buildClusterItems(
    [
      r("v1.0.0", RefKind.Tag),
      r("origin/upstream-only", RefKind.Remote),
      r("feature", RefKind.Branch),
      r("origin/feature", RefKind.Remote),
      r("main", RefKind.Branch),
      r("origin/main", RefKind.Remote),
    ],
    "main",
  );
  const twoWorktrees = [wt("wt-a"), wt("wt-b")];

  it.each([
    { maxVisible: 1, expectedItems: 0, expectedWorktrees: 0, overflow: 6 },
    { maxVisible: 3, expectedItems: 1, expectedWorktrees: 0, overflow: 5 },
    { maxVisible: 6, expectedItems: 4, expectedWorktrees: 0, overflow: 2 },
    { maxVisible: 7, expectedItems: 4, expectedWorktrees: 2, overflow: 0 },
  ])(
    "preserves detached HEAD -> current -> local/group -> remote -> tag -> worktree order at cap=$maxVisible",
    ({ maxVisible, expectedItems, expectedWorktrees, overflow }) => {
      const res = partitionClusterDisplay({
        isDetachedHead: true,
        items: fullPriorityItems,
        detachedWorktrees: twoWorktrees,
        maxVisible,
      });
      expect(res.showDetachedHead).toBe(true);
      expect(res.visibleItems).toEqual(fullPriorityItems.slice(0, expectedItems));
      expect(res.visibleWorktrees).toEqual(twoWorktrees.slice(0, expectedWorktrees));
      expect(res.overflowCount).toBe(overflow);
      expect(res.totalCount).toBe(7);
    },
  );

  it("handles a release commit with current branch, 12 tags, and a detached worktree", () => {
    const tags = Array.from({ length: 12 }, (_, i) => r(`v2.${10 + i}.0`, RefKind.Tag));
    const items = buildClusterItems([...tags, r("main", RefKind.Branch), r("origin/main", RefKind.Remote)], "main");
    const worktrees = [wt("release-wt")];

    const inline = partitionClusterDisplay({ isDetachedHead: false, items, detachedWorktrees: worktrees });
    expect(inline.totalCount).toBe(14);
    expect(inline.visibleItems).toEqual([items[0], items[1]]);
    expect(inline.visibleWorktrees).toEqual([]);
    expect(inline.overflowCount).toBe(12);

    const column = partitionClusterDisplay({
      isDetachedHead: false,
      items,
      detachedWorktrees: worktrees,
      maxVisible: DEFAULT_COLUMN_MAX_VISIBLE,
    });
    expect(column.visibleItems).toEqual([items[0]]);
    expect(column.overflowCount).toBe(13);
    expect(column.visibleItems.length + column.overflowCount).toBe(column.totalCount);
  });

  it("fills remaining slots with detached worktrees and returns fresh arrays", () => {
    const items = buildClusterItems([r("main", RefKind.Branch)], "main");
    const worktrees = [wt("wt-1"), wt("wt-2"), wt("wt-3")];

    const res = partitionClusterDisplay({
      isDetachedHead: false,
      items,
      detachedWorktrees: worktrees,
      maxVisible: 3,
    });
    expect(res.visibleItems).toEqual(items);
    expect(res.visibleWorktrees).toEqual([worktrees[0]]);
    expect(res.overflowCount).toBe(2);

    res.visibleItems.pop();
    res.visibleWorktrees.pop();
    expect(items).toHaveLength(1);
    expect(worktrees).toHaveLength(3);
  });

  describe("expanded combined groups", () => {
    const oneRemote = (extraTags: number) =>
      buildClusterItems(
        [
          r("main", RefKind.Branch),
          r("origin/main", RefKind.Remote),
          ...Array.from({ length: extraTags }, (_, i) => r(`v1.${i}.0`, RefKind.Tag)),
        ],
        "main",
      );

    const fiveRemotes = (extraTags: number) =>
      buildClusterItems(
        [
          r("main", RefKind.Branch),
          ...["origin", "upstream", "fork1", "fork2", "mirror"].map((rem) => r(`${rem}/main`, RefKind.Remote)),
          ...Array.from({ length: extraTags }, (_, i) => r(`v1.${i}.0`, RefKind.Tag)),
        ],
        "main",
      );

    it.each([
      {
        label: "1+1 remote alone fits inline at maxVisible=2 (no overflow)",
        isDetachedHead: false,
        items: oneRemote(0),
        maxVisible: 2,
        canExpand: true,
        visibleCount: 1,
        overflowCount: 0,
      },
      {
        label: "1+1 remote + 1 tag fits inline at maxVisible=3 (no overflow)",
        isDetachedHead: false,
        items: oneRemote(1),
        maxVisible: 3,
        canExpand: true,
        visibleCount: 2,
        overflowCount: 0,
      },
      {
        label: "1+1 remote + 3 tags expands inline at maxVisible=3, pushing trailing tags to +3",
        isDetachedHead: false,
        items: oneRemote(3),
        maxVisible: 3,
        canExpand: true,
        visibleCount: 1,
        overflowCount: 3,
      },
      {
        label: "1+1 remote alone rejected at narrow maxVisible=1",
        isDetachedHead: false,
        items: oneRemote(0),
        maxVisible: 1,
        canExpand: false,
        visibleCount: 1,
        overflowCount: 0,
      },
      {
        label: "1+1 remote + 1 tag rejected at maxVisible=2 (pillSlotBudget=1 < 2)",
        isDetachedHead: false,
        items: oneRemote(1),
        maxVisible: 2,
        canExpand: false,
        visibleCount: 2,
        overflowCount: 0,
      },
      {
        label: "1+5 remotes alone rejected at maxVisible=3 (6 slots > 3)",
        isDetachedHead: false,
        items: fiveRemotes(0),
        maxVisible: 3,
        canExpand: false,
        visibleCount: 1,
        overflowCount: 0,
      },
      {
        label: "1+5 remotes + 12 tags rejected at maxVisible=3, stays collapsed with +11",
        isDetachedHead: false,
        items: fiveRemotes(12),
        maxVisible: 3,
        canExpand: false,
        visibleCount: 2,
        overflowCount: 11,
      },
      {
        label: "detached HEAD + 1+1 remote fits inline at maxVisible=3 (no overflow)",
        isDetachedHead: true,
        items: oneRemote(0),
        maxVisible: 3,
        canExpand: true,
        visibleCount: 1,
        overflowCount: 0,
      },
      {
        label: "detached HEAD + 1+1 remote + 1 tag rejected at maxVisible=3 (slotsUpToGroup=3 > 2)",
        isDetachedHead: true,
        items: oneRemote(1),
        maxVisible: 3,
        canExpand: false,
        visibleCount: 2,
        overflowCount: 0,
      },
    ])("$label", ({ isDetachedHead, items, maxVisible, canExpand, visibleCount, overflowCount }) => {
      const input = { isDetachedHead, items, detachedWorktrees: [], maxVisible };
      expect(canExpandGroupInline(input, "main")).toBe(canExpand);

      const res = partitionClusterDisplay({ ...input, expandedBase: "main" });
      expect(res.inlineExpandedBase).toBe(canExpand ? "main" : null);
      expect(res.visibleItems).toHaveLength(visibleCount);
      expect(res.overflowCount).toBe(overflowCount);
      expect((res.showDetachedHead ? 1 : 0) + res.visibleItems.length + res.overflowCount).toBe(res.totalCount);
    });

    it("returns false and null inlineExpandedBase for unknown or non-grouped branch names", () => {
      const items = buildClusterItems([r("main", RefKind.Branch), r("v1.0", RefKind.Tag)], "main");
      const input = { isDetachedHead: false, items, detachedWorktrees: [], maxVisible: 3 };
      expect(canExpandGroupInline(input, "main")).toBe(false);
      expect(canExpandGroupInline(input, "missing")).toBe(false);
      expect(partitionClusterDisplay({ ...input, expandedBase: "main" }).inlineExpandedBase).toBeNull();
    });
  });
});

describe("groupClusterSections", () => {
  it("groups detached HEAD, local/combined/remote branches, tags, and worktrees while preserving order", () => {
    const items = buildClusterItems(
      [
        r("v2.0.0", RefKind.Tag),
        r("v1.0.0", RefKind.Tag),
        r("origin/remote-only", RefKind.Remote),
        r("feature", RefKind.Branch),
        r("main", RefKind.Branch),
        r("origin/main", RefKind.Remote),
      ],
      "main",
    );
    const worktrees = [wt("wt-a"), wt("wt-b")];

    const sections = groupClusterSections({
      isDetachedHead: true,
      items,
      detachedWorktrees: worktrees,
    });

    expect(sections.hasDetachedHead).toBe(true);
    expect(sections.branches.map((it) => (it.type === "group" ? `group:${it.base}` : `${it.ref.kind}:${it.ref.name}`))).toEqual([
      "group:main",
      "branch:feature",
      "remote:origin/remote-only",
    ]);
    expect(sections.tags.map((it) => (it.type === "single" ? it.ref.name : ""))).toEqual(["v2.0.0", "v1.0.0"]);
    expect(sections.worktrees).toEqual(worktrees);
    expect(sections.worktrees).not.toBe(worktrees);
  });

  it("leaves unused sections empty for tags-only and detached-HEAD-only commits", () => {
    const tagsOnly = groupClusterSections({
      isDetachedHead: false,
      items: buildClusterItems([r("v1.0", RefKind.Tag)], null),
      detachedWorktrees: [],
    });
    expect(tagsOnly.hasDetachedHead).toBe(false);
    expect(tagsOnly.branches).toEqual([]);
    expect(tagsOnly.tags).toHaveLength(1);
    expect(tagsOnly.worktrees).toEqual([]);

    const detachedOnly = groupClusterSections({
      isDetachedHead: true,
      items: [],
      detachedWorktrees: [],
    });
    expect(detachedOnly.hasDetachedHead).toBe(true);
    expect(detachedOnly.branches).toEqual([]);
    expect(detachedOnly.tags).toEqual([]);
    expect(detachedOnly.worktrees).toEqual([]);
  });
});
