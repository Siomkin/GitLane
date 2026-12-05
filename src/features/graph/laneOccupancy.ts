import type { RepoGraph } from "@/lib/api";

/** Maximum graph lane crossing each visual row. Edge intervals are applied to
 * a range-chmax tree in O(edges log rows), then materialized once. Stash queries
 * scan only their bounded context span instead of the whole graph. */
export function buildLaneOccupancy(
  graph: RepoGraph | null,
  visualRowByGraphRow: number[],
  rowCount: number,
): number[] {
  if (!graph || rowCount === 0) return new Array(rowCount).fill(-1);
  const tree = new Int32Array(rowCount * 4);
  tree.fill(-1);

  const update = (
    node: number,
    left: number,
    right: number,
    from: number,
    to: number,
    lane: number,
  ) => {
    if (from <= left && right <= to) {
      tree[node] = Math.max(tree[node], lane);
      return;
    }
    const middle = (left + right) >>> 1;
    if (from <= middle) update(node * 2, left, middle, from, to, lane);
    if (to > middle) update(node * 2 + 1, middle + 1, right, from, to, lane);
  };

  const addRange = (from: number, to: number, lane: number) => {
    const start = Math.max(0, Math.min(from, to));
    const end = Math.min(rowCount - 1, Math.max(from, to));
    if (start <= end) update(1, 0, rowCount - 1, start, end, lane);
  };

  for (const commit of graph.commits) {
    const row = visualRowByGraphRow[commit.row];
    if (row !== undefined) addRange(row, row, commit.lane);
  }

  for (const edge of graph.edges) {
    const fromRow = visualRowByGraphRow[edge.fromRow];
    const toRow = visualRowByGraphRow[edge.toRow];
    if (fromRow === undefined || toRow === undefined) continue;
    addRange(fromRow, toRow, Math.max(edge.fromLane, edge.toLane));
  }

  const maxByRow = new Array<number>(rowCount).fill(-1);
  const materialize = (
    node: number,
    left: number,
    right: number,
    inherited: number,
  ) => {
    const lane = Math.max(inherited, tree[node]);
    if (left === right) {
      maxByRow[left] = lane;
      return;
    }
    const middle = (left + right) >>> 1;
    materialize(node * 2, left, middle, lane);
    materialize(node * 2 + 1, middle + 1, right, lane);
  };
  materialize(1, 0, rowCount - 1, -1);
  return maxByRow;
}

export function maxLaneInSpan(maxByRow: number[], rowA: number, rowB: number): number {
  const from = Math.max(0, Math.min(rowA, rowB));
  const to = Math.min(maxByRow.length - 1, Math.max(rowA, rowB));
  let max = -1;
  for (let row = from; row <= to; row += 1) max = Math.max(max, maxByRow[row] ?? -1);
  return max;
}
