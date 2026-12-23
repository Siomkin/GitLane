import { describe, it, expect } from "vitest";
import { RowKind } from "./refs";
import {
  buildRefTree,
  flattenRefTree,
  navGroupKey,
  splitRefPrefix,
  type FlatRefTreeRow,
} from "./refTree";

interface TestRef {
  name: string;
  order: number;
}

const refs = (...names: string[]): TestRef[] => names.map((name, order) => ({ name, order }));

const summarize = (rows: FlatRefTreeRow<TestRef>[]) =>
  rows.map((row) =>
    row.kind === "group"
      ? `${"  ".repeat(row.depth)}[${row.expanded ? "-" : "+"}] ${row.label} (${row.count}) <${row.key}>`
      : `${"  ".repeat(row.depth)}${row.displayName} (${row.item.name})`,
  );

describe("splitRefPrefix", () => {
  it("returns null prefix for plain names without slashes", () => {
    expect(splitRefPrefix("main")).toEqual({ prefix: null, leaf: "main" });
  });

  it("splits single-level and multi-level slash names on the final segment", () => {
    expect(splitRefPrefix("feature/login")).toEqual({ prefix: "feature/", leaf: "login" });
    expect(splitRefPrefix("release/v1.2/rc1")).toEqual({ prefix: "release/v1.2/", leaf: "rc1" });
  });

  it("handles empty segments defensively", () => {
    expect(splitRefPrefix("/main")).toEqual({ prefix: null, leaf: "main" });
    expect(splitRefPrefix("main/")).toEqual({ prefix: null, leaf: "main" });
    expect(splitRefPrefix("feature//login")).toEqual({ prefix: "feature/", leaf: "login" });
    expect(splitRefPrefix("")).toEqual({ prefix: null, leaf: "" });
    expect(splitRefPrefix("///")).toEqual({ prefix: null, leaf: "///" });
  });
});

describe("navGroupKey", () => {
  it("scopes keys by row kind and path", () => {
    expect(navGroupKey(RowKind.Local, "feature")).toBe("local|feature");
    expect(navGroupKey(RowKind.Remote, "origin/feature")).toBe("remote|origin/feature");
    expect(navGroupKey(RowKind.Tag, "feature")).toBe("tag|feature");
  });
});

describe("buildRefTree", () => {
  it("returns an empty node with count 0 for empty input", () => {
    expect(buildRefTree([])).toEqual({ dirs: [], leaves: [], count: 0, commonRemote: null });
  });

  it("groups slashed refs, sorts sibling folders numerically, preserves incoming leaf order, and counts recursively", () => {
    // Incoming order simulates recency / newest-first ordering (not alphabetical).
    const items = refs(
      "release/v1.10/rc2",
      "release/v1.9/rc1",
      "release/v1.10/rc1",
      "feature/zebra",
      "feature/alpha",
      "develop",
      "main",
    );
    const tree = buildRefTree(items);

    expect(tree.count).toBe(7);
    expect(tree.leaves.map((r) => r.name)).toEqual(["develop", "main"]);
    expect(tree.dirs.map(([name]) => name)).toEqual(["feature", "release"]);

    const featureNode = tree.dirs[0][1];
    expect(featureNode.count).toBe(2);
    // Preserves incoming leaf order (zebra before alpha).
    expect(featureNode.leaves.map((r) => r.name)).toEqual(["feature/zebra", "feature/alpha"]);

    const releaseNode = tree.dirs[1][1];
    expect(releaseNode.count).toBe(3);
    // Numeric collation puts v1.9 before v1.10.
    expect(releaseNode.dirs.map(([name]) => name)).toEqual(["v1.9", "v1.10"]);
    expect(releaseNode.dirs[1][1].leaves.map((r) => r.name)).toEqual([
      "release/v1.10/rc2",
      "release/v1.10/rc1",
    ]);
  });

  it("ignores empty segments and safely handles Object.prototype keys", () => {
    const tree = buildRefTree(refs("feature//login", "/solo", "toString/branch", "constructor/other"));
    expect(tree.count).toBe(4);
    expect(tree.leaves.map((r) => r.name)).toEqual(["/solo"]);
    expect(tree.dirs.map(([name]) => name)).toEqual(["constructor", "feature", "toString"]);
  });
});

describe("flattenRefTree", () => {
  it("walks folders before direct leaves and exposes relative leaf displayName", () => {
    const tree = buildRefTree(
      refs("main", "develop", "feature/login", "feature/payment", "hotfix/urgent-fix"),
    );
    const rows = flattenRefTree(tree, {
      rowKind: RowKind.Local,
      collapsed: {},
      filtering: false,
    });

    expect(summarize(rows)).toEqual([
      "[-] feature (2) <local|feature>",
      "  login (feature/login)",
      "  payment (feature/payment)",
      "[-] hotfix (1) <local|hotfix>",
      "  urgent-fix (hotfix/urgent-fix)",
      "main (main)",
      "develop (develop)",
    ]);
  });

  it("preserves numeric-descending tag order inside folders and at root", () => {
    const tree = buildRefTree(
      refs("v2.0.0", "v1.9.0", "prod/2026-04", "prod/2026-03", "test/2026-02"),
    );
    const rows = flattenRefTree(tree, {
      rowKind: RowKind.Tag,
      collapsed: {},
      filtering: false,
    });

    expect(summarize(rows)).toEqual([
      "[-] prod (2) <tag|prod>",
      "  2026-04 (prod/2026-04)",
      "  2026-03 (prod/2026-03)",
      "[-] test (1) <tag|test>",
      "  2026-02 (test/2026-02)",
      "v2.0.0 (v2.0.0)",
      "v1.9.0 (v1.9.0)",
    ]);
  });

  it("collapses single-child intermediate folder chains into one group row", () => {
    const tree = buildRefTree(refs("release/v1.2/rc1", "release/v1.2/hotfix-i18n"));
    const rows = flattenRefTree(tree, {
      rowKind: RowKind.Local,
      collapsed: {},
      filtering: false,
    });

    expect(rows).toEqual([
      {
        kind: "group",
        key: "local|release/v1.2",
        path: "release/v1.2",
        label: "release/v1.2",
        depth: 0,
        expanded: true,
        count: 2,
      },
      { kind: "leaf", item: { name: "release/v1.2/rc1", order: 0 }, depth: 1, displayName: "rc1" },
      {
        kind: "leaf",
        item: { name: "release/v1.2/hotfix-i18n", order: 1 },
        depth: 1,
        displayName: "hotfix-i18n",
      },
    ]);
  });

  it("does not collapse folders that hold direct leaves alongside child folders, and keeps relative labels for nested collapsed chains", () => {
    const tree = buildRefTree(
      refs(
        "origin/main",
        "origin/feature/login",
        "origin/feature/payment",
        "origin/release/v1.2/rc1",
      ),
    );
    const rows = flattenRefTree(tree, {
      rowKind: RowKind.Remote,
      collapsed: {},
      filtering: false,
    });

    expect(summarize(rows)).toEqual([
      "[-] origin (4) <remote|origin>",
      "  [-] feature (2) <remote|origin/feature>",
      "    login (origin/feature/login)",
      "    payment (origin/feature/payment)",
      "  [-] release/v1.2 (1) <remote|origin/release/v1.2>",
      "    rc1 (origin/release/v1.2/rc1)",
      "  main (origin/main)",
    ]);
  });

  it("omits children of collapsed groups while keeping their recursive count and isolating by RowKind", () => {
    const tree = buildRefTree(refs("feature/login", "feature/payment", "hotfix/urgent-fix"));
    const collapsed = { [navGroupKey(RowKind.Local, "feature")]: true as const };

    const localRows = flattenRefTree(tree, {
      rowKind: RowKind.Local,
      collapsed,
      filtering: false,
    });
    expect(summarize(localRows)).toEqual([
      "[+] feature (2) <local|feature>",
      "[-] hotfix (1) <local|hotfix>",
      "  urgent-fix (hotfix/urgent-fix)",
    ]);

    // Same collapsed map does not affect Tag groups.
    const tagRows = flattenRefTree(tree, {
      rowKind: RowKind.Tag,
      collapsed,
      filtering: false,
    });
    expect(summarize(tagRows)).toEqual([
      "[-] feature (2) <tag|feature>",
      "  login (feature/login)",
      "  payment (feature/payment)",
      "[-] hotfix (1) <tag|hotfix>",
      "  urgent-fix (hotfix/urgent-fix)",
    ]);
  });

  it("force-expands collapsed groups when filtering without mutating the collapsed map", () => {
    const tree = buildRefTree(refs("hotfix/urgent-fix"));
    const collapsed: Record<string, true> = Object.freeze({
      [navGroupKey(RowKind.Local, "hotfix")]: true as const,
    });

    const filteredRows = flattenRefTree(tree, {
      rowKind: RowKind.Local,
      collapsed,
      filtering: true,
    });
    expect(summarize(filteredRows)).toEqual([
      "[-] hotfix (1) <local|hotfix>",
      "  urgent-fix (hotfix/urgent-fix)",
    ]);
    expect(collapsed).toEqual({ "local|hotfix": true });

    // Clearing the filter restores the collapsed state.
    const restoredRows = flattenRefTree(tree, {
      rowKind: RowKind.Local,
      collapsed,
      filtering: false,
    });
    expect(summarize(restoredRows)).toEqual(["[+] hotfix (1) <local|hotfix>"]);
  });

  it("keeps a collapsed chain key stable when a new sibling splits the chain", () => {
    const collapsed = { [navGroupKey(RowKind.Local, "release/v1.2")]: true as const };
    const splitTree = buildRefTree(refs("release/v1.2/rc1", "release/v1.3/rc1"));

    const rows = flattenRefTree(splitTree, {
      rowKind: RowKind.Local,
      collapsed,
      filtering: false,
    });
    expect(summarize(rows)).toEqual([
      "[-] release (2) <local|release>",
      "  [+] v1.2 (1) <local|release/v1.2>",
      "  [-] v1.3 (1) <local|release/v1.3>",
      "    rc1 (release/v1.3/rc1)",
    ]);
  });
});

describe("flattenRefTree — remoteOwner", () => {
  /** Folder path → the remote it stands for, for every folder that has one. */
  const owners = (refsByRemote: Record<string, string[]>, rowKind: RowKind = RowKind.Remote) => {
    const items = Object.entries(refsByRemote).flatMap(([remote, names]) =>
      names.map((name) => ({ name, remote: remote === "none" ? null : remote })),
    );
    return Object.fromEntries(
      flattenRefTree(buildRefTree(items), { rowKind, collapsed: {}, filtering: false }).flatMap((row) =>
        row.kind === "group" && row.remoteOwner ? [[row.path, row.remoteOwner]] : [],
      ),
    );
  };

  it("marks a remote's root folder and not the branch prefixes inside it", () => {
    expect(owners({ origin: ["origin/main", "origin/feature/a", "origin/feature/b"] })).toEqual({ origin: "origin" });
  });

  it("resolves slashed remote names and leaves their shared parent unowned", () => {
    expect(
      owners({ "team/a": ["team/a/main", "team/a/dev"], "team/b": ["team/b/main", "team/b/dev"] }),
    ).toEqual({ "team/a": "team/a", "team/b": "team/b" });
  });

  it("resolves a root folder collapsed into its only child", () => {
    expect(owners({ origin: ["origin/feature/a", "origin/feature/b"] })).toEqual({ "origin/feature": "origin" });
  });

  it("keeps remotes that are prefixes of each other apart", () => {
    expect(
      owners({
        origin: ["origin/main", "origin/feature/a", "origin/feature/b"],
        "origin/mirror": ["origin/mirror/main", "origin/mirror/dev"],
      })["origin/mirror"],
    ).toBe("origin/mirror");
    expect(
      owners({ origin: ["origin/main"], "origin/mirror": ["origin/mirror/main", "origin/mirror/dev"] }),
    ).not.toHaveProperty("origin");
  });

  it("gives no owner to unowned refs or to other sections", () => {
    expect(owners({ none: ["git-svn/a", "git-svn/b"] })).toEqual({});
    expect(owners({ origin: ["origin/main", "origin/dev"] }, RowKind.Local)).toEqual({});
  });
});
