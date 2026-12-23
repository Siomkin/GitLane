import { describe, it, expect } from "vitest";
import { NavViewMode } from "@/store/ui";
import { NavCategory, RowKind } from "./refs";
import { navGroupKey } from "./refTree";
import { buildNavItems, navItemHeight, navItemKey, NavItemKind, type NavListItem } from "./navItems";
import type { NavigatorSections } from "./useNavigatorSections";

const ref = (name: string, over: Partial<{ pinned: boolean; current: boolean }> = {}) => ({
  name,
  oid: "c1",
  pinned: false,
  ...over,
});
const section = <T,>(items: T[], separatorAt: number | null = null) => ({
  items,
  separatorAt,
  total: items.length,
});

const sections = (over: Partial<NavigatorSections> = {}): NavigatorSections =>
  ({
    locals: section([ref("main", { current: true }), ref("feature")]),
    remotes: section([ref("origin/main")]),
    tags: section([ref("v1.0.0")]),
    worktrees: section([
      { wt: { name: "wt", path: "/wt", branch: "feature", isMain: false }, oid: "c1", isActive: false, label: "feature" },
    ]),
    stashes: section([{ stash: { index: 0, message: "wip", oid: "s1", timestamp: 0, baseOid: "c1", baseTimestamp: 0, context: [] } }]),
    unavailable: { worktrees: null, stashes: null },
    stashesTruncated: false,
    detachedRemovable: [],
    filtering: false,
    isEmpty: false,
    ...over,
  }) as NavigatorSections;

const kinds = (items: NavListItem[]) => items.map((i) => i.kind);
const labels = (items: NavListItem[]) =>
  items.map((i) =>
    i.kind === NavItemKind.Header
      ? `#${i.label}`
      : i.kind === NavItemKind.Ref
        ? i.item.name
        : i.kind,
  );

describe("buildNavItems", () => {
  it("interleaves headers with their rows in All", () => {
    const items = buildNavItems(NavCategory.All, sections(), { showSweep: false });
    expect(labels(items)).toEqual([
      "#Branches", "main", "feature",
      "#Remotes", "origin/main",
      "#Worktrees", "worktree",
      "#Tags", "v1.0.0",
      "#Stashes", "stash",
    ]);
  });

  it("omits a section header when that section has no visible rows", () => {
    const items = buildNavItems(
      NavCategory.All,
      sections({ tags: section([]), stashes: section([]) }),
      { showSweep: false },
    );
    expect(labels(items)).not.toContain("#Tags");
    expect(labels(items)).not.toContain("#Stashes");
  });

  it("places the pinned separator between the runs it divides", () => {
    const items = buildNavItems(
      NavCategory.Branches,
      sections({ locals: section([ref("pinned", { pinned: true }), ref("plain")], 1) }),
      { showSweep: false },
    );
    expect(kinds(items)).toEqual([NavItemKind.Ref, NavItemKind.Separator, NavItemKind.Ref]);
  });

  it("counts rows in a header without letting the separator inflate it", () => {
    const items = buildNavItems(
      NavCategory.All,
      sections({ locals: section([ref("a", { pinned: true }), ref("b")], 1) }),
      { showSweep: false },
    );
    const header = items.find((i) => i.kind === NavItemKind.Header && i.label === "Branches");
    expect(header).toMatchObject({ count: 2 });
  });

  it("hangs the sweep on the Worktrees header in All, but gives it its own row in the category", () => {
    const all = buildNavItems(NavCategory.All, sections(), { showSweep: true });
    expect(all.find((i) => i.kind === NavItemKind.Header && i.label === "Worktrees")).toMatchObject({
      sweep: true,
    });
    expect(kinds(all)).not.toContain(NavItemKind.Sweep);

    const category = buildNavItems(NavCategory.Worktrees, sections(), { showSweep: true });
    expect(kinds(category)).toEqual([NavItemKind.Sweep, NavItemKind.Worktree]);
  });

  it("returns a flat list for a single category", () => {
    const items = buildNavItems(NavCategory.Tags, sections(), { showSweep: false });
    expect(kinds(items)).toEqual([NavItemKind.Ref]);
  });

  it("gives every item a height, and keys that survive a name shared across kinds", () => {
    const items = buildNavItems(NavCategory.All, sections(), { showSweep: false });
    for (const item of items) expect(navItemHeight(item)).toBeGreaterThan(0);

    const branch: NavListItem = { kind: NavItemKind.Ref, rowKind: RowKind.Local, item: ref("release") };
    const tag: NavListItem = { kind: NavItemKind.Ref, rowKind: RowKind.Tag, item: ref("release") };
    expect(navItemKey(branch, 0)).not.toBe(navItemKey(tag, 1));

    const keys = items.map(navItemKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("buildNavItems — unavailable sections", () => {
  const unavailable = { worktrees: "wt boom", stashes: "stash boom" };

  it("leads the Worktrees and Stashes groups with a notice, kept out of the header count", () => {
    const items = buildNavItems(NavCategory.All, sections({ unavailable }), { showSweep: false });
    expect(labels(items)).toEqual([
      "#Branches", "main", "feature",
      "#Remotes", "origin/main",
      "#Worktrees", "unavailable", "worktree",
      "#Tags", "v1.0.0",
      "#Stashes", "unavailable", "stash",
    ]);
    const headers = items.filter((i) => i.kind === NavItemKind.Header);
    expect(headers.map((h) => h.kind === NavItemKind.Header && h.count)).toEqual([2, 1, 1, 1, 1]);
  });

  it("shows the notice for an otherwise-empty section rather than dropping the group", () => {
    const items = buildNavItems(
      NavCategory.All,
      sections({ stashes: section([]), unavailable: { worktrees: null, stashes: "boom" } }),
      { showSweep: false },
    );
    expect(labels(items).slice(-2)).toEqual(["#Stashes", "unavailable"]);
    expect(items[items.length - 1]).toEqual({ kind: NavItemKind.Unavailable, noun: "stashes", message: "boom" });
  });

  it("leads a single category with its notice and hides it while filtering", () => {
    const stashItems = buildNavItems(NavCategory.Stashes, sections({ unavailable }), { showSweep: false });
    expect(kinds(stashItems)).toEqual([NavItemKind.Unavailable, NavItemKind.Stash]);
    const filtered = buildNavItems(
      NavCategory.Stashes,
      sections({ unavailable, filtering: true }),
      { showSweep: false },
    );
    expect(kinds(filtered)).toEqual([NavItemKind.Stash]);
    // The Branches category never carries a section notice.
    expect(kinds(buildNavItems(NavCategory.Branches, sections({ unavailable }), { showSweep: false }))).toEqual([
      NavItemKind.Ref,
      NavItemKind.Ref,
    ]);
  });

  it("sizes and keys the notice like a stash row", () => {
    const item = { kind: NavItemKind.Unavailable, noun: "stashes", message: "boom" } as const;
    expect(navItemHeight(item)).toBe(32);
    expect(navItemKey(item, 3)).toBe("unavailable:stashes");
  });

  it("trails a capped stash list with a 'showing the first N' note, not counted, hidden while filtering", () => {
    const capped = buildNavItems(NavCategory.All, sections({ stashesTruncated: true }), { showSweep: false });
    const last = capped[capped.length - 1];
    expect(last).toEqual({ kind: NavItemKind.Notice, section: "stashes", text: "Showing the first 1 stashes." });
    const header = capped.find((i) => i.kind === NavItemKind.Header && i.label === "Stashes");
    expect(header?.kind === NavItemKind.Header && header.count).toBe(1);
    expect(navItemHeight(last)).toBe(32);
    expect(navItemKey(last, 0)).toBe("notice:stashes");

    const filtered = buildNavItems(
      NavCategory.Stashes,
      sections({ stashesTruncated: true, filtering: true }),
      { showSweep: false },
    );
    expect(kinds(filtered)).toEqual([NavItemKind.Stash]);
  });
});

describe("buildNavItems — tree view mode", () => {
  const treeSections = (over: Partial<NavigatorSections> = {}) =>
    sections({
      locals: section(
        [
          ref("feature/login", { current: true }),
          ref("release/v1.2/rc1", { pinned: true }),
          ref("feature/payment"),
          ref("hotfix/urgent-fix"),
          ref("develop"),
        ],
        2,
      ),
      remotes: section([
        ref("origin/main"),
        ref("origin/feature/login"),
        ref("origin/feature/payment"),
      ]),
      tags: section([
        ref("v2.0.0"),
        ref("v1.9.0"),
        ref("prod/2026-04"),
        ref("prod/2026-03"),
        ref("test/2026-02"),
      ]),
      ...over,
    });

  it("hoists current and pinned refs with dimmedPrefix above a separator and groups unpinned refs", () => {
    const items = buildNavItems(NavCategory.Branches, treeSections(), {
      showSweep: false,
      viewMode: NavViewMode.Tree,
    });

    expect(items).toMatchObject([
      {
        kind: NavItemKind.Ref,
        rowKind: RowKind.Local,
        item: { name: "feature/login", current: true },
        depth: 0,
        displayName: "login",
        dimmedPrefix: "feature/",
      },
      {
        kind: NavItemKind.Ref,
        rowKind: RowKind.Local,
        item: { name: "release/v1.2/rc1", pinned: true },
        depth: 0,
        displayName: "rc1",
        dimmedPrefix: "release/v1.2/",
      },
      { kind: NavItemKind.Separator, section: "Branches" },
      {
        kind: NavItemKind.Group,
        rowKind: RowKind.Local,
        key: "local|feature",
        path: "feature",
        label: "feature",
        depth: 0,
        expanded: true,
        count: 1,
      },
      {
        kind: NavItemKind.Ref,
        rowKind: RowKind.Local,
        item: { name: "feature/payment" },
        depth: 1,
        displayName: "payment",
      },
      {
        kind: NavItemKind.Group,
        rowKind: RowKind.Local,
        key: "local|hotfix",
        path: "hotfix",
        label: "hotfix",
        depth: 0,
        expanded: true,
        count: 1,
      },
      {
        kind: NavItemKind.Ref,
        rowKind: RowKind.Local,
        item: { name: "hotfix/urgent-fix" },
        depth: 1,
        displayName: "urgent-fix",
      },
      {
        kind: NavItemKind.Ref,
        rowKind: RowKind.Local,
        item: { name: "develop" },
        depth: 0,
        displayName: "develop",
      },
    ]);

    // Hoisted refs are never duplicated in the unpinned tree below.
    const refNames = items
      .filter((i): i is Extract<NavListItem, { kind: typeof NavItemKind.Ref }> => i.kind === NavItemKind.Ref)
      .map((i) => i.item.name);
    expect(refNames).toEqual([
      "feature/login",
      "release/v1.2/rc1",
      "feature/payment",
      "hotfix/urgent-fix",
      "develop",
    ]);
  });

  it("omits dimmedPrefix on hoisted refs without a slash, and omits separator when one side is empty", () => {
    const onlyHoisted = buildNavItems(
      NavCategory.Branches,
      sections({ locals: section([ref("main", { current: true })]) }),
      { showSweep: false, viewMode: NavViewMode.Tree },
    );
    expect(onlyHoisted).toHaveLength(1);
    expect(onlyHoisted[0]).toEqual({
      kind: NavItemKind.Ref,
      rowKind: RowKind.Local,
      item: ref("main", { current: true }),
      depth: 0,
    });

    const onlyTree = buildNavItems(
      NavCategory.Tags,
      sections({ tags: section([ref("prod/2026-04"), ref("v2.0.0")]) }),
      { showSweep: false, viewMode: NavViewMode.Tree },
    );
    expect(kinds(onlyTree)).toEqual([NavItemKind.Group, NavItemKind.Ref, NavItemKind.Ref]);
  });

  it("renders flat rows with no groups when viewMode is Flat", () => {
    const items = buildNavItems(NavCategory.Branches, treeSections(), {
      showSweep: false,
      viewMode: NavViewMode.Flat,
    });
    expect(kinds(items)).not.toContain(NavItemKind.Group);
    expect(kinds(items)).toEqual([
      NavItemKind.Ref,
      NavItemKind.Ref,
      NavItemKind.Separator,
      NavItemKind.Ref,
      NavItemKind.Ref,
      NavItemKind.Ref,
    ]);
  });

  it("groups locals, remotes, and tags in All while keeping Worktrees and Stashes flat and excluding Group rows from header counts", () => {
    const collapsedGroups = {
      [navGroupKey(RowKind.Local, "feature")]: true as const,
    };
    const items = buildNavItems(NavCategory.All, treeSections(), {
      showSweep: false,
      viewMode: NavViewMode.Tree,
      collapsedGroups,
    });

    const headers = items.filter(
      (i): i is Extract<NavListItem, { kind: typeof NavItemKind.Header }> =>
        i.kind === NavItemKind.Header,
    );
    // Counts reflect actual refs (5 locals even with `feature` collapsed, 3 remotes, 1 worktree, 5 tags, 1 stash).
    expect(headers.map((h) => [h.label, h.count])).toEqual([
      ["Branches", 5],
      ["Remotes", 3],
      ["Worktrees", 1],
      ["Tags", 5],
      ["Stashes", 1],
    ]);

    // Hoisted `feature/login` remains visible above the collapsed `feature` folder.
    const featureGroup = items.find(
      (i) => i.kind === NavItemKind.Group && i.key === "local|feature",
    );
    expect(featureGroup).toMatchObject({ expanded: false, count: 1 });
    expect(items.some((i) => i.kind === NavItemKind.Ref && i.item.name === "feature/login")).toBe(true);
    expect(items.some((i) => i.kind === NavItemKind.Ref && i.item.name === "feature/payment")).toBe(false);

    // Worktrees and Stashes stay flat in both All and single-category views.
    expect(
      kinds(buildNavItems(NavCategory.Worktrees, treeSections(), { showSweep: false, viewMode: NavViewMode.Tree })),
    ).toEqual([NavItemKind.Worktree]);
    expect(
      kinds(buildNavItems(NavCategory.Stashes, treeSections(), { showSweep: false, viewMode: NavViewMode.Tree })),
    ).toEqual([NavItemKind.Stash]);
  });

  it("auto-expands collapsed groups while filtering in Tree mode", () => {
    const collapsedGroups = Object.freeze({
      [navGroupKey(RowKind.Local, "hotfix")]: true as const,
    });
    const items = buildNavItems(
      NavCategory.Branches,
      sections({
        locals: section([ref("hotfix/urgent-fix")]),
        filtering: true,
      }),
      { showSweep: false, viewMode: NavViewMode.Tree, collapsedGroups },
    );
    expect(items).toMatchObject([
      { kind: NavItemKind.Group, key: "local|hotfix", expanded: true, count: 1 },
      { kind: NavItemKind.Ref, item: { name: "hotfix/urgent-fix" }, depth: 1, displayName: "urgent-fix" },
    ]);
    expect(collapsedGroups).toEqual({ "local|hotfix": true });
  });

  it("gives Group items 30px height and collision-free keys across kinds and refs", () => {
    const items = buildNavItems(NavCategory.All, treeSections(), {
      showSweep: false,
      viewMode: NavViewMode.Tree,
    });
    const groups = items.filter(
      (i): i is Extract<NavListItem, { kind: typeof NavItemKind.Group }> =>
        i.kind === NavItemKind.Group,
    );
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      expect(navItemHeight(group)).toBe(30);
      expect(navItemKey(group, 0)).toBe(`group:${group.rowKind}:${group.path}`);
    }

    const localGroup: NavListItem = {
      kind: NavItemKind.Group,
      rowKind: RowKind.Local,
      key: "local|release",
      path: "release",
      label: "release",
      depth: 0,
      expanded: true,
      count: 1,
    };
    const tagGroup: NavListItem = {
      ...localGroup,
      rowKind: RowKind.Tag,
      key: "tag|release",
    };
    const localRef: NavListItem = {
      kind: NavItemKind.Ref,
      rowKind: RowKind.Local,
      item: ref("release"),
    };
    expect(navItemKey(localGroup, 0)).toBe("group:local:release");
    expect(navItemKey(tagGroup, 1)).toBe("group:tag:release");
    expect(new Set([navItemKey(localGroup, 0), navItemKey(tagGroup, 1), navItemKey(localRef, 2)]).size).toBe(3);

    const allKeys = items.map(navItemKey);
    expect(new Set(allKeys).size).toBe(allKeys.length);
  });
});

describe("buildNavItems — collapsible top-level sections", () => {
  it("hides all rows of collapsed sections in All while preserving count, section key, and following sections", () => {
    const items = buildNavItems(
      NavCategory.All,
      sections({
        tags: section([ref("v2.0.0"), ref("prod/2026-04"), ref("v1.0.0")]),
      }),
      {
        showSweep: true,
        viewMode: NavViewMode.Tree,
        collapsedSections: { tags: true, worktrees: true },
      },
    );

    expect(labels(items)).toEqual([
      "#Branches", "main", "separator", "feature",
      "#Remotes", "group", "origin/main",
      "#Worktrees",
      "#Tags",
      "#Stashes", "stash",
    ]);

    const tagsHeader = items.find((i) => i.kind === NavItemKind.Header && i.section === "tags");
    expect(tagsHeader).toMatchObject({
      kind: NavItemKind.Header,
      section: "tags",
      count: 3,
      expanded: false,
    });
    expect(navItemKey(tagsHeader!, 0)).toBe("header:tags");

    const worktreesHeader = items.find((i) => i.kind === NavItemKind.Header && i.section === "worktrees");
    expect(worktreesHeader).toMatchObject({
      kind: NavItemKind.Header,
      section: "worktrees",
      count: 1,
      expanded: false,
      sweep: true,
    });
  });

  it("force-expands collapsed sections during active search without mutating collapsedSections", () => {
    const collapsedSections = Object.freeze({ tags: true as const });
    const items = buildNavItems(
      NavCategory.All,
      sections({
        locals: section([]),
        remotes: section([]),
        worktrees: section([]),
        tags: section([ref("v2.10.0")]),
        stashes: section([]),
        filtering: true,
      }),
      { showSweep: false, viewMode: NavViewMode.Tree, collapsedSections },
    );

    expect(labels(items)).toEqual(["#Tags", "v2.10.0"]);
    expect(items[0]).toMatchObject({
      kind: NavItemKind.Header,
      section: "tags",
      count: 1,
      expanded: true,
    });
    expect(collapsedSections).toEqual({ tags: true });
  });

  it("leaves dedicated category tabs unaffected by All-view section collapse", () => {
    const items = buildNavItems(NavCategory.Tags, sections({ tags: section([ref("v1.0.0"), ref("v2.0.0")]) }), {
      showSweep: false,
      viewMode: NavViewMode.Tree,
      collapsedSections: { tags: true },
    });

    expect(labels(items)).toEqual(["v1.0.0", "v2.0.0"]);
  });

  it("keeps unavailable-only collapsed sections visible as collapsed headers and reveals their notice when expanded", () => {
    const unavailableOnly = sections({
      stashes: section([]),
      unavailable: { worktrees: null, stashes: "boom" },
    });
    const collapsed = buildNavItems(NavCategory.All, unavailableOnly, {
      showSweep: false,
      collapsedSections: { stashes: true },
    });
    expect(collapsed[collapsed.length - 1]).toMatchObject({
      kind: NavItemKind.Header,
      section: "stashes",
      count: 0,
      expanded: false,
    });
    expect(kinds(collapsed)).not.toContain(NavItemKind.Unavailable);

    const expanded = buildNavItems(NavCategory.All, unavailableOnly, {
      showSweep: false,
      collapsedSections: {},
    });
    expect(labels(expanded).slice(-2)).toEqual(["#Stashes", "unavailable"]);
  });

  it("attaches tagRefresh to Tags header in All view and prepends TagRefresh in Tags tab", () => {
    const withTags = sections({ tags: section([ref("v1.0.0")]) });
    const allItems = buildNavItems(NavCategory.All, withTags, {
      showSweep: false,
      showTagRefresh: true,
    });
    const tagsHeader = allItems.find(
      (item) => item.kind === NavItemKind.Header && item.section === "tags",
    );
    expect(tagsHeader).toMatchObject({ kind: NavItemKind.Header, section: "tags", tagRefresh: true });

    const tabItems = buildNavItems(NavCategory.Tags, withTags, {
      showSweep: false,
      showTagRefresh: true,
    });
    expect(tabItems[0]).toEqual({ kind: NavItemKind.TagRefresh });
    expect(tabItems[1]).toMatchObject({ kind: NavItemKind.Ref, rowKind: RowKind.Tag });
  });
});

describe("buildNavItems — Add remote row", () => {
  it("leads a non-empty Remotes tab, and is absent from an empty one and from All", () => {
    const opts = { showSweep: false };
    expect(kinds(buildNavItems(NavCategory.Remotes, sections(), opts))).toEqual([
      NavItemKind.AddRemote,
      NavItemKind.Ref,
    ]);
    expect(buildNavItems(NavCategory.Remotes, sections({ remotes: section([]) }), opts)).toEqual([]);
    expect(kinds(buildNavItems(NavCategory.All, sections(), opts))).not.toContain(NavItemKind.AddRemote);
  });
});
