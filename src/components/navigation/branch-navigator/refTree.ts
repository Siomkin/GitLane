// Pure `/`-prefix tree builder and flattener for local branches, remote
// branches, and tags in `BranchNavigator`. Mirrors the single-child chain
// collapsing convention in `src/lib/pathTree.ts`, while preserving each
// section's incoming leaf order (`byRecency` for branches, numeric-descending
// for tags) instead of re-sorting leaves lexicographically.

import { RowKind } from "./refs";

/** Split `name` on `/`, ignoring empty segments defensively (leading, trailing,
 * or repeated slashes). */
function splitSegments(name: string): string[] {
  return name.split("/").filter((segment) => segment.length > 0);
}

/** Split a ref name into its dimmed folder prefix (including trailing `/`) and
 * leaf segment. Returns `{ prefix: null, leaf: name }` when the ref has no
 * folder segments. */
export function splitRefPrefix(name: string): { prefix: string | null; leaf: string } {
  const segments = splitSegments(name);
  if (segments.length === 0) return { prefix: null, leaf: name };
  if (segments.length === 1) return { prefix: null, leaf: segments[0] };
  return {
    prefix: `${segments.slice(0, -1).join("/")}/`,
    leaf: segments[segments.length - 1],
  };
}

/** Stable per-section group persistence key (`${kind}|${path}`), scoped by
 * `RowKind` so collapsing `feature` in Branches does not collapse `feature` in
 * Tags or Remotes. Mirrors `pinKey` in `./refs`. */
export function navGroupKey(kind: RowKind, path: string): string {
  return `${kind}|${path}`;
}

/** Expansion-independent ref tree node. Sibling folders sort with numeric
 * collation; direct leaves preserve incoming order; `count` caches the total
 * recursive leaf count under this node. */
export interface RefTreeNode<T> {
  readonly dirs: readonly (readonly [name: string, node: RefTreeNode<T>])[];
  readonly leaves: readonly T[];
  readonly count: number;
  /** The one remote every ref below belongs to; null when they differ or any has
   * none. */
  readonly commonRemote: string | null;
}

/** What the tree reads from a ref. */
export interface RefTreeItem {
  name: string;
  remote?: string | null;
}

export type FlatRefTreeRow<T> =
  | {
      kind: "group";
      key: string;
      path: string;
      label: string;
      depth: number;
      expanded: boolean;
      count: number;
      /** Set only on the folder that stands for a whole remote. */
      remoteOwner?: string;
    }
  | {
      kind: "leaf";
      item: T;
      depth: number;
      displayName: string;
    };

export interface FlattenRefTreeOptions {
  rowKind: RowKind;
  collapsed: Readonly<Record<string, true>>;
  filtering: boolean;
}

interface MutableRefNode<T> {
  dirs: Map<string, MutableRefNode<T>>;
  leaves: T[];
}

const compareFolderNames = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true });

/** Group `items` by `/`-separated prefix segments. Preserves incoming leaf
 * order inside every folder, sorts sibling folders with `numeric: true`, and
 * computes recursive leaf counts once. */
export function buildRefTree<T extends RefTreeItem>(items: readonly T[]): RefTreeNode<T> {
  const root: MutableRefNode<T> = { dirs: new Map(), leaves: [] };
  for (const item of items) {
    const segments = splitSegments(item.name);
    let node = root;
    for (let i = 0; i < segments.length - 1; i++) {
      const segment = segments[i];
      let next = node.dirs.get(segment);
      if (!next) {
        next = { dirs: new Map(), leaves: [] };
        node.dirs.set(segment, next);
      }
      node = next;
    }
    node.leaves.push(item);
  }

  const finalize = (node: MutableRefNode<T>): RefTreeNode<T> => {
    const dirs = [...node.dirs.keys()]
      .sort(compareFolderNames)
      .map((name) => [name, finalize(node.dirs.get(name)!)] as const);
    const count =
      node.leaves.length + dirs.reduce((total, [, child]) => total + child.count, 0);
    const remotes = new Set([
      ...node.leaves.map((leaf) => leaf.remote ?? null),
      ...dirs.map(([, child]) => child.commonRemote),
    ]);
    const commonRemote = remotes.size === 1 ? [...remotes][0] : null;
    return { dirs, leaves: node.leaves, count, commonRemote };
  };

  return finalize(root);
}

/** The remote a folder stands for, or undefined. Its refs must all belong to one
 * remote, and its parent must lie outside that remote: `feature` under `origin`
 * is a branch prefix, not a remote. The name is never split on `/`, because a
 * remote name can contain one. */
function remoteOwnerOf(commonRemote: string | null, parentPath: string): string | undefined {
  if (commonRemote === null) return undefined;
  const inside = parentPath === commonRemote || parentPath.startsWith(`${commonRemote}/`);
  return inside ? undefined : commonRemote;
}

/** Walk `tree` depth-first, folders before direct leaves, collapsing
 * single-child intermediate folder chains (`0` direct leaves + `1` child
 * folder) into one group row. While `filtering` is true, every group is forced
 * open without mutating `collapsed`. */
export function flattenRefTree<T extends RefTreeItem>(
  tree: RefTreeNode<T>,
  opts: FlattenRefTreeOptions,
): FlatRefTreeRow<T>[] {
  const { rowKind, collapsed, filtering } = opts;
  const rows: FlatRefTreeRow<T>[] = [];

  const walk = (node: RefTreeNode<T>, depth: number, prefix: string) => {
    for (const [name, child] of node.dirs) {
      let dir = child;
      let label = name;
      let path = prefix ? `${prefix}/${name}` : name;
      while (dir.dirs.length === 1 && dir.leaves.length === 0) {
        const [childName, childDir] = dir.dirs[0];
        label += `/${childName}`;
        path += `/${childName}`;
        dir = childDir;
      }
      const key = navGroupKey(rowKind, path);
      const expanded = filtering || collapsed[key] !== true;
      rows.push({
        kind: "group",
        key,
        path,
        label,
        depth,
        expanded,
        count: dir.count,
        remoteOwner: rowKind === RowKind.Remote ? remoteOwnerOf(dir.commonRemote, prefix) : undefined,
      });
      if (expanded) walk(dir, depth + 1, path);
    }

    for (const item of node.leaves) {
      rows.push({
        kind: "leaf",
        item,
        depth,
        displayName: splitRefPrefix(item.name).leaf,
      });
    }
  };

  walk(tree, 0, "");
  return rows;
}
