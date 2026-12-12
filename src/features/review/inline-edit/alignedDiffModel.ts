import {
  classifyLines,
  countLines,
  FILE_VIEW_MAX_LINES,
  LineChange,
  myers,
} from "@/features/repo-files/file-workspace/lineChanges";

export function alignedDiffModel(base: string, draft: string) {
  if (Math.max(countLines(base), countLines(draft)) > FILE_VIEW_MAX_LINES) return null;
  const left = base === "" ? [] : base.replace(/\n$/, "").split("\n");
  const right = draft === "" ? [] : draft.replace(/\n$/, "").split("\n");
  if (left.length === 0) {
    return {
      left,
      removed: new Set<number>(),
      anchors: new Array<number>(right.length).fill(0),
      changes: {
        tags: new Array<LineChange>(right.length).fill(LineChange.Added),
        deletedBefore: new Set<number>(),
        deletedAtEnd: false,
      },
    };
  }
  if (right.length === 0) {
    return {
      left,
      removed: new Set(Array.from({ length: left.length }, (_, i) => i)),
      anchors: [] as number[],
      changes: {
        tags: [] as LineChange[],
        deletedBefore: new Set<number>(),
        deletedAtEnd: true,
      },
    };
  }
  const ops = myers(left, right);
  const anchors: number[] = [];
  const removed = new Set<number>();
  let row = 0;
  let paired = 0;
  for (const op of ops ?? []) {
    if (op === "del") {
      removed.add(row++);
    } else {
      anchors.push(op === "eq" ? row : Math.min(paired, Math.max(0, left.length - 1)));
      if (op === "eq") row++;
      paired = op === "eq" ? row : Math.min(row, paired + 1);
    }
  }
  return { left, removed, anchors, changes: classifyLines(right, ops) };
}
