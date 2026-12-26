// Conflicts that need no judgement: the sides differ only in layout, or one side
// only re-laid-out lines the other really changed. Always takes one side whole.

import type { ConflictFileContent } from "@/lib/api";
import {
  conflictRegionCount,
  hasMalformedHunk,
  splitFileLines,
  type AutoRule,
  type HunkChoice,
  type Region,
} from "@/features/conflicts/conflictModel";
import { diffLines } from "@/features/conflicts/three-way/lineDiff";
import { flatten, mergeFileOf } from "@/features/conflicts/three-way/mergeBlocks";
import { languageOf, layoutKeys } from "./layoutKeys";

export interface AutoResolution {
  regionIdx: number;
  rule: AutoRule;
  decision: "ours" | "theirs";
}

const cache = new WeakMap<ConflictFileContent, AutoResolution[]>();

/** What the rules settle in one file, memoized on the loaded content object. */
export function autoResolutions(content: ConflictFileContent): AutoResolution[] {
  let found = cache.get(content);
  if (!found) cache.set(content, (found = resolve(content)));
  return found;
}

/** False for an automatic decision the rules no longer reach. Its hunk print can't
 * tell: the ancestor may have changed while both sides stayed the same. */
export function autoStands(content: ConflictFileContent, regionIdx: number, choice: HunkChoice): boolean {
  if (choice.kind !== "whole" || !choice.auto) return true;
  const now = autoResolutions(content).find((found) => found.regionIdx === regionIdx);
  return now?.rule === choice.auto && now.decision === choice.decision;
}

function resolve(content: ConflictFileContent): AutoResolution[] {
  const language = languageOf(content.path);
  const { regions } = mergeFileOf(content);
  if (!language || hasMalformedHunk(regions) || hasStrayMarkers(content.content, regions)) return [];

  const keysOf = (lines: string[]) => layoutKeys(lines, language);
  const ours = flatten(regions, "ours");
  const theirs = flatten(regions, "theirs");
  const oursKeys = keysOf(ours.lines);
  const theirsKeys = keysOf(theirs.lines);
  const [baseKeys, oursStageKeys, theirsStageKeys] = [content.base, content.ours, content.theirs].map((text) =>
    keysOf(splitFileLines(text ?? "")),
  );
  if (!oursKeys || !theirsKeys || !baseKeys || !oursStageKeys || !theirsStageKeys) return [];

  const staged = content.base !== null && content.ours !== null && content.theirs !== null;
  const keys = { ours: oursKeys, theirs: theirsKeys, base: baseKeys, oursStage: oursStageKeys, theirsStage: theirsStageKeys };
  const spans = staged ? ancestorSpans(regions, ours.starts, theirs.starts, keys) : null;
  return regions.flatMap((region, regionIdx): AutoResolution[] => {
    if (region.kind !== "cf") return [];
    const cut = (keys: string[], [start, end]: Range) => keys.slice(start, end).join("\n");
    const at = (starts: number[], lines: string[]): Range => [starts[regionIdx], starts[regionIdx] + lines.length];
    if (cut(oursKeys, at(ours.starts, region.ours)) === cut(theirsKeys, at(theirs.starts, region.theirs)))
      return [{ regionIdx, rule: "same", decision: "ours" }];

    const span = spans?.[regionIdx];
    const base = span && cut(baseKeys, span.base);
    // An empty ancestor was added to, not reformatted.
    if (!span || !base) return [];
    // Git merged one side's change in here by itself, so neither side's lines are whole.
    if (cut(oursKeys, span.ours) !== cut(oursStageKeys, span.oursStage)) return [];
    if (cut(theirsKeys, span.theirs) !== cut(theirsStageKeys, span.theirsStage)) return [];
    if (cut(oursKeys, span.ours) === base) return [{ regionIdx, rule: "reformat", decision: "theirs" }];
    if (cut(theirsKeys, span.theirs) === base) return [{ regionIdx, rule: "reformat", decision: "ours" }];
    return [];
  });
}

/** A criss-cross merge nests markers in the ancestor section, which
 * `parseConflict` cuts in the wrong place without calling it malformed. */
const hasStrayMarkers = (text: string, regions: Region[]) =>
  splitFileLines(text).filter((line) => /^(<{7}|>{7})/.test(line)).length !== 2 * conflictRegionCount(regions);

/** `[start, end)` lines. */
type Range = [number, number];
type Text = "ours" | "theirs" | "base" | "oursStage" | "theirsStage";
type Span = Record<Text, Range>;

/**
 * What each conflict must be compared as: every line between the nearest context
 * lines that both sides kept from the same ancestor line. Git moves lines the
 * sides share out of a conflict, so the lines between its markers alone can make
 * an added line look like a reformatted one. Conflicts with no such line between
 * them share a span, and so are judged together.
 *
 * Lines are matched by key: matched by text, a re-indented line can pair with a
 * different line that happens to have its new indentation.
 */
function ancestorSpans(
  regions: Region[],
  oursStarts: number[],
  theirsStarts: number[],
  keys: Record<Text, string[]>,
): Span[] | null {
  const oursStage = keptFrom(keys.oursStage, keys.ours);
  const theirsStage = keptFrom(keys.theirsStage, keys.theirs);
  const oursBase = keptFrom(keys.base, keys.oursStage);
  const theirsBase = keptFrom(keys.base, keys.theirsStage);
  if (!oursStage || !theirsStage || !oursBase || !theirsBase) return null;

  const spans: Span[] = [];
  const startAt = (at: Record<Text, number>): Span => ({
    ours: [at.ours, at.ours],
    theirs: [at.theirs, at.theirs],
    base: [at.base, at.base],
    oursStage: [at.oursStage, at.oursStage],
    theirsStage: [at.theirsStage, at.theirsStage],
  });
  let span = startAt({ ours: 0, theirs: 0, base: 0, oursStage: 0, theirsStage: 0 });
  const endAt = (at: Record<Text, number>) => {
    for (const text of Object.keys(at) as Text[]) span[text][1] = at[text];
  };
  regions.forEach((region, idx) => {
    spans.push(span);
    if (region.kind === "cf") return;
    for (let i = 0; i < region.lines.length; i++) {
      const o = oursStarts[idx] + i;
      const t = theirsStarts[idx] + i;
      const os = oursStage[o];
      const ts = theirsStage[t];
      if (os === undefined || ts === undefined) continue;
      const b = oursBase[os];
      if (b === undefined || b !== theirsBase[ts]) continue;
      endAt({ ours: o, theirs: t, base: b, oursStage: os, theirsStage: ts });
      span = startAt({ ours: o + 1, theirs: t + 1, base: b + 1, oursStage: os + 1, theirsStage: ts + 1 });
    }
  });
  endAt({
    ours: keys.ours.length,
    theirs: keys.theirs.length,
    base: keys.base.length,
    oursStage: keys.oursStage.length,
    theirsStage: keys.theirsStage.length,
  });
  return spans;
}

/** For each line of `lines`, the line of `old` it was kept from, if any. */
function keptFrom(old: string[], lines: string[]): (number | undefined)[] | null {
  const chunks = diffLines(old, lines);
  if (!chunks) return null;
  const from = new Array<number | undefined>(lines.length);
  let a = 0;
  let b = 0;
  for (const chunk of [...chunks, { a0: old.length, a1: 0, b0: lines.length, b1: 0 }]) {
    while (b < chunk.b0) from[b++] = a++;
    a = chunk.a1;
    b = chunk.b1;
  }
  return from;
}
