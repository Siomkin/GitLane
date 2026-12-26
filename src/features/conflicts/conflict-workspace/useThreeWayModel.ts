// The three-way editor's view model: the rows to paint and what each control
// in them does, on top of the resolver.

import { useMemo } from "react";
import type { ConflictFileContent } from "@/lib/api";
import {
  endsWithNewline,
  splitFileLines,
  usesCrlf,
  type HunkChoice,
} from "@/features/conflicts/conflictModel";
import type { BlockEdit } from "@/features/conflicts/three-way/blockEdits";
import { autoResolutions } from "@/features/conflicts/auto-resolve/autoRules";
import { layoutFile, type LayoutItem, type ThreeWayLayout } from "@/features/conflicts/three-way/layout";
import { restoreEndings, stripCr } from "@/features/conflicts/three-way/lineDiff";
import type { MergeFile } from "@/features/conflicts/three-way/mergeBlocks";
import type { ResultActions } from "@/features/conflicts/three-way/ResultPane";
import type { ConflictResolver } from "@/features/conflicts/useConflictResolver";

export interface ThreeWayModel {
  layout: ThreeWayLayout;
  actions: ResultActions;
  /** Both sides added the file: it has no common ancestor. */
  noAncestor: boolean;
  /** Undecided conflicts Auto-resolve would settle, and those it already has. */
  auto: { available: number; resolved: number };
  onAutoResolve: () => void;
  onUndoAuto: () => void;
  onApplyPending: () => void;
  onTakeAll: (side: "ours" | "theirs") => void;
}

const sameText = (a: string[], b: string[]) => a.length === b.length && a.every((line, i) => line === stripCr(b[i]));

export function useThreeWayModel({
  path,
  content,
  file,
  choices,
  edits,
  rewrite,
  resolver,
}: {
  path: string;
  content: ConflictFileContent | null;
  file: MergeFile;
  choices: Record<number, HunkChoice>;
  edits: Record<number, BlockEdit>;
  /** An agent's whole-file text, when it replaced every hunk. */
  rewrite: string | null;
  resolver: ConflictResolver;
}): ThreeWayModel {
  const layout = useMemo(() => layoutFile(file, choices, edits, rewrite), [file, choices, edits, rewrite]);

  const available =
    content && rewrite === null ? autoResolutions(content).filter((r) => !choices[r.regionIdx]).length : 0;
  const resolved = Object.values(choices).filter((c) => c.kind === "whole" && c.auto).length;

  const onEdit = (item: LayoutItem, lines: string[]) => {
    if (item.rewrite) {
      if (!content || rewrite === null) return;
      const text = restoreEndings(lines, splitFileLines(rewrite), usesCrlf(splitFileLines(content.content))).join("\n");
      resolver.setFileResolution(path, text && endsWithNewline(content.content) ? `${text}\n` : text, content.content);
    } else if (item.block.kind === "conflict") {
      // Typed back to the ancestor it showed while open: still nobody's decision.
      const base = item.block.base ?? [];
      const reopened = sameText(lines, base) || (base.length === 0 && lines.join("\n") === "");
      if (item.choice?.kind === "custom" && reopened) resolver.undo(path, item.block.regionIdx);
      else resolver.setCustomResolution(path, item.block.regionIdx, lines);
    } else {
      // Typed back to what git merged: nothing left to undo.
      const untouched = item.block.kind === "context" && sameText(lines, item.block.merged);
      resolver.setBlockEdit(path, item.idx, untouched ? null : { kind: "custom", lines });
    }
  };

  return {
    layout,
    noAncestor: content?.base === null && content.ours !== null,
    actions: {
      onEdit,
      onDecide: (regionIdx, decision) => resolver.decide(path, regionIdx, decision),
      onApply: (item) => resolver.setBlockEdit(path, item.idx, { kind: "apply" }),
      onIgnore: (item) => resolver.setBlockEdit(path, item.idx, { kind: "ignore" }),
      onUndo: (item) => {
        if (item.rewrite) resolver.resetFile(path);
        else if (item.block.kind === "conflict") resolver.undo(path, item.block.regionIdx);
        else resolver.setBlockEdit(path, item.idx, null);
      },
    },
    auto: { available, resolved },
    onAutoResolve: () => resolver.autoResolve(path),
    onUndoAuto: () => resolver.undoAuto(path),
    onApplyPending: () => resolver.applyPending(path),
    onTakeAll: (side) => resolver.takeAll(path, side),
  };
}
