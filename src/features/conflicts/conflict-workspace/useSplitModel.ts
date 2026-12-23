// The side-by-side editor's view model: which lines are ticked, and what each
// tick or edit does, on top of the resolver.

import { useMemo } from "react";
import {
  buildLineEditor,
  pickSelection,
  toggledLine,
  unpickedLines,
  wholeSideOf,
  withBlock,
  type ConflictRegion,
  type EditorSide,
  type HunkChoice,
  type LineEditor,
  type LineSelection,
  type Region,
} from "@/features/conflicts/conflictModel";
import type { ConflictResolver } from "@/features/conflicts/useConflictResolver";

export interface SplitModel {
  editor: LineEditor;
  onToggleLine: (idx: number, side: EditorSide, lineIdx: number) => void;
  onSetBlock: (idx: number, side: EditorSide, on: boolean) => void;
  onTakeBlock: (idx: number, which: "a" | "b" | "both") => void;
  onSelectAll: (side: EditorSide, on: boolean) => void;
  onEditOutput: (idx: number, lines: string[]) => void;
}

const NO_PICKS: LineSelection = new Set();

export function useSplitModel({
  path,
  regions,
  choices,
  active,
  resolver,
}: {
  path: string;
  regions: Region[];
  choices: Record<number, HunkChoice>;
  /** Only the open view is worth building for a long file. */
  active: boolean;
  resolver: ConflictResolver;
}): SplitModel {
  const editor = useMemo(() => {
    const conflict = (idx: number) => regions[idx] as ConflictRegion;
    return buildLineEditor(
      active ? regions : [],
      (idx) => (choices[idx] ? pickSelection(conflict(idx), choices[idx]) : NO_PICKS),
      (idx) => unpickedLines(conflict(idx), choices[idx]),
    );
  }, [active, regions, choices]);

  const pick = (idx: number, update: (current: LineSelection, region: ConflictRegion) => LineSelection) => {
    const region = regions[idx];
    if (region?.kind !== "cf") return;
    const next = update(pickSelection(region, choices[idx]), region);
    const whole = wholeSideOf(region, next);
    if (next.size === 0) resolver.undo(path, idx);
    else if (whole) resolver.decide(path, idx, whole);
    else resolver.setLineSelection(path, idx, next);
  };
  const setBlock = (idx: number, side: EditorSide, on: boolean) =>
    pick(idx, (current, region) => withBlock(current, region, side, on));

  return {
    editor,
    onToggleLine: (idx, side, lineIdx) => pick(idx, (current) => toggledLine(current, side, lineIdx)),
    onSetBlock: setBlock,
    onTakeBlock: (idx, which) =>
      resolver.decide(path, idx, which === "a" ? "ours" : which === "b" ? "theirs" : "both"),
    // Text the user typed is not a tick to overwrite.
    onSelectAll: (side, on) =>
      regions.forEach((region, idx) => {
        if (region.kind === "cf" && choices[idx]?.kind !== "custom") setBlock(idx, side, on);
      }),
    onEditOutput: (idx, lines) => {
      // Typed text erased again: the field is empty as it was while open.
      if (choices[idx]?.kind === "custom" && lines.join("\n") === "") resolver.undo(path, idx);
      else resolver.setCustomResolution(path, idx, lines);
    },
  };
}
