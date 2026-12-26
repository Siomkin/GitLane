// Pure view-model derivations for the conflict workspace (GL-179): operation-
// aware side labels, per-file decision/pick mapping out of the resolver's
// `path::idx` maps, per-file stage readiness, the next file to open, and the
// selected file's resolution flags. Framework-free — `useConflictWorkspaceModel`
// memoizes over these; the tests drive them directly.

import type { ConflictFileContent } from "@/lib/api";
import { i18n } from "@/lib/i18n";
import type { ActiveOperationKind, OperationFile } from "@/store/repo";
import {
  buildResolved,
  conflictRegionCount,
  decidedCount,
  endsWithNewline,
  hasMalformedHunk,
  hunkFingerprint,
  isResolved,
  parseConflict,
  type HunkChoice,
  type Region,
} from "@/features/conflicts/conflictModel";
import { autoStands } from "@/features/conflicts/auto-resolve/autoRules";
import {
  editedRegions,
  editsFor,
  pendingBlocks,
  type FileBlockEdits,
} from "@/features/conflicts/three-way/blockEdits";
import { cellMatcher } from "@/features/conflicts/conflictResolver/keys";
import { mergeFileOf } from "@/features/conflicts/three-way/mergeBlocks";
import type { EditorMode } from "@/features/conflicts/useConflictResolver";

/** The resolver's per-cell state, which every staging derivation reads as a
 * set: each `HunkChoice` carries the hunk fingerprint it must be validated
 * against, and a whole-file rewrite supersedes every choice for its path.
 * `ConflictResolver` satisfies this structurally, so callers pass the resolver
 * itself. */
export interface Resolutions {
  choices: Record<string, HunkChoice>;
  fileText: Record<string, { text: string; from: string }>;
  blockEdits: Record<string, FileBlockEdits>;
  /** Pending one-side changes hold staging back only in the three-way view:
   * the others show, and stage, git's own merge of them. */
  mode: EditorMode;
}

/**
 * Git inverts ours/theirs during a rebase: HEAD ("ours", index stage 2) is the
 * commit you're replaying *onto*, and the patch being applied ("theirs", stage
 * 3) is your own commit. The "ours"/"theirs" buttons map straight to git's
 * `--ours`/`--theirs`, so the side *labels* must be operation-aware or a user
 * mid-rebase picks the opposite of what they intend. A handoff carry (GL-74)
 * re-applies the destination's own uncommitted changes onto the handed-off
 * branch: "ours" (stage 2) is that branch, "theirs" (stage 3) is the
 * destination's prior changes being replayed.
 */
export function sideLabels(
  kind: ActiveOperationKind | null,
  headBranch: string | null,
): { oursSub: string; theirsSub: string } {
  const rebasing = kind === "rebase";
  const carrying = kind === "carry";
  return {
    oursSub: rebasing
      ? i18n.t("conflicts:sideLabels.rebasedOnto")
      : headBranch
        ? i18n.t("conflicts:sideLabels.branchOurs", { branch: headBranch })
        : i18n.t("conflicts:sideLabels.currentOurs"),
    theirsSub: rebasing
      ? i18n.t("conflicts:sideLabels.yourCommit")
      : carrying
        ? i18n.t("conflicts:sideLabels.carriedChanges")
        : i18n.t("conflicts:sideLabels.incomingTheirs"),
  };
}

/** Hunk-indexed cells for one file, pulled out of a resolver `path::idx` map. */
export function fileCells<T>(
  regions: Region[],
  all: Record<string, T>,
  path: string,
): Record<number, T> {
  const out: Record<number, T> = {};
  regions.forEach((_, idx) => {
    const v = all[`${path}::${idx}`];
    if (v !== undefined) out[idx] = v;
  });
  return out;
}

/**
 * The merged text for one cached file when its local decisions fully resolve
 * it, else null: unloaded/binary content or an undecided hunk means the file is
 * not ready to stage. Zero conflict regions (markers edited away externally)
 * counts as ready — the content stages as-is.
 *
 * Every decision must carry a fingerprint matching the hunk it applies to
 * (GL-180): a decision recorded against different hunk content — the file
 * changed on disk since the user chose — counts as undecided, so a stale
 * choice can never assemble the wrong merge.
 */
export function resolvedTextFor(
  content: ConflictFileContent | undefined,
  path: string,
  { choices, fileText, blockEdits, mode }: Resolutions,
): string | null {
  if (!content || content.binary) return null;
  const whole = fileText[path];
  if (whole && whole.from === content.content) return whole.text;
  const { regions, blocks } = mergeFileOf(content);
  const edits = editsFor(blockEdits[path], content);
  if (mode === "three-way" && pendingBlocks(blocks, edits).length > 0) return null;
  const cells = fileCells(regions, choices, path);
  // Every choice must carry a fingerprint matching the hunk it applies to
  // (GL-180): a choice recorded against different hunk content — the file
  // changed on disk since the user chose — counts as undecided, so a stale
  // choice can never assemble the wrong merge.
  for (const idxStr of Object.keys(cells)) {
    const idx = Number(idxStr);
    const region = regions[idx];
    const valid =
      region?.kind === "cf" && cells[idx].print === hunkFingerprint(region) && autoStands(content, idx, cells[idx]);
    if (!valid) delete cells[idx];
  }
  const ready = conflictRegionCount(regions) === 0 || isResolved(regions, cells);
  if (!ready) return null;
  return buildResolved(editedRegions(content, edits), cells, endsWithNewline(content.content));
}

/** Stage-all eligibility: any unstaged text file is fully decided locally.
 * Gated on the file's CURRENT kind, not just the cached content — a refresh
 * can reclassify a file as binary/deleted while stale text sits in the cache,
 * and stale text must never qualify it for staging (GL-179 review). */
export function stageAllEligible(
  files: OperationFile[],
  contentFor: (path: string) => ConflictFileContent | undefined,
  resolutions: Resolutions,
): boolean {
  return files.some(
    (f) => !f.resolved && f.kind === "text" && resolvedTextFor(contentFor(f.path), f.path, resolutions) !== null,
  );
}

/** How one file should be staged, decided against its freshly-read disk copy. */
export type StagePlan =
  /** Write the merged text rebuilt from the (validated) in-app decisions. */
  | { action: "write"; text: string }
  /** No markers left on disk — stage the worktree copy as-is (the same path as
   * per-file "Mark resolved", so the two flows never diverge; GL-180). */
  | { action: "stageAsIs" }
  /** Not ready: reclassified/gone/binary content, or the hunks changed on disk
   * since the user decided. Nothing must be written. */
  | { action: "skip" };

/**
 * Decide the staging action for one file from its live operation entry and the
 * content just re-read from disk (GL-180). Staging paths call this *after*
 * revalidating, so the plan is always built against the disk copy — never the
 * render-time cache: a mid-run external edit, reclassification, or already-
 * completed stage yields "skip" instead of a stale write.
 */
export function stagePlanFor(
  file: OperationFile | null | undefined,
  fresh: ConflictFileContent | null,
  resolutions: Resolutions,
): StagePlan {
  if (!file || file.resolved || file.kind !== "text") return { action: "skip" };
  if (!fresh || fresh.binary) return { action: "skip" };
  const unmarked = conflictRegionCount(parseConflict(fresh.content)) === 0;
  const edits = resolutions.blockEdits[file.path];
  const typed = Object.values(edits?.blocks ?? {}).some((edit) => edit.kind === "custom");
  // The text moved under the edits, so they are about to be dropped. Staging
  // now would lose lines the user typed or bring back a change they ignored.
  if (edits && edits.from !== fresh.content && (typed || !unmarked)) return { action: "skip" };
  if (unmarked && !typed) return { action: "stageAsIs" };
  const text = resolvedTextFor(fresh, file.path, resolutions);
  return text == null ? { action: "skip" } : { action: "write", text };
}

/** The file to open after `path` is staged: the next unresolved one, wrapping
 * around; null when none is left. */
export function nextUnresolved(files: OperationFile[], path: string): string | null {
  const at = files.findIndex((f) => f.path === path);
  const rest = [...files.slice(at + 1), ...files.slice(0, Math.max(at, 0))];
  return rest.find((f) => !f.resolved)?.path ?? null;
}

/** How far each unstaged file's local decisions got, for the files that have
 * any. The total is 0 when the file's content is no longer loaded. */
export function draftProgress(
  files: OperationFile[],
  contentFor: (path: string) => ConflictFileContent | undefined,
  { choices, fileText, blockEdits }: Resolutions,
): Record<string, { decided: number; total: number }> {
  const drafts: Record<string, { decided: number; total: number }> = {};
  for (const { path, resolved } of files) {
    const decided = Object.keys(choices).filter(cellMatcher(path)).length;
    const touched = decided > 0 || path in fileText || Object.keys(blockEdits[path]?.blocks ?? {}).length > 0;
    if (resolved || !touched) continue;
    const content = contentFor(path);
    const total = content ? conflictRegionCount(mergeFileOf(content).regions) : 0;
    drafts[path] = { decided: path in fileText ? total : decided, total };
  }
  return drafts;
}

/** The selected file's resolution flags driving the editor chrome. */
export interface FileResolutionState {
  totalHunks: number;
  decided: number;
  /** One-side changes still to apply or ignore before the three-way view stages. */
  pending: number;
  /** Corrupt/truncated markers can't be reconstructed in-app — block staging
   * and tell the user to fix the file in their own editor. */
  malformed: boolean;
  /** A text file whose loaded content has no conflict markers left — edited
   * away externally, or emptied entirely — counts as resolved: `git add` it
   * as-is. Gated on loaded, non-binary content (not `regions.length`) so an
   * empty file (zero regions) still qualifies rather than getting stuck. */
  noMarkers: boolean;
  /** Binary conflicts (and text classified binary) resolve as-is — the user
   * picks a side, or stages an external resolution via "Mark resolved". */
  binary: boolean;
  /** Whole-file conflicts (binary, text-as-binary, or modify/delete) stage
   * their worktree copy as-is via `git add` when resolved manually. */
  wholeFile: boolean;
  staged: boolean;
  resolved: boolean;
}

export function fileResolutionState(
  selectedFile: OperationFile | null,
  content: ConflictFileContent | null,
  regions: Region[],
  fileChoices: Record<number, HunkChoice>,
  /** A whole-file agent rewrite that still matches the loaded conflicted body. */
  fileOverride = false,
  /** Pending one-side changes that hold staging back in the current mode. */
  pendingChanges = 0,
): FileResolutionState {
  const pending = fileOverride ? 0 : pendingChanges;
  const totalHunks = conflictRegionCount(regions);
  const decided = fileOverride ? totalHunks : decidedCount(regions, fileChoices);
  const malformed = hasMalformedHunk(regions);
  const textContentReady =
    !!selectedFile && selectedFile.kind === "text" && !!content && !content.binary;
  const noMarkers = textContentReady && totalHunks === 0;
  const binary =
    !!selectedFile &&
    (selectedFile.kind === "binary" || (selectedFile.kind === "text" && !!content?.binary));
  const wholeFile = binary || selectedFile?.kind === "deleted";
  const staged = !!selectedFile?.resolved;
  const resolved =
    staged ||
    noMarkers ||
    fileOverride ||
    (totalHunks > 0 && pending === 0 && isResolved(regions, fileChoices));
  return { totalHunks, decided, pending, malformed, noMarkers, binary, wholeFile, staged, resolved };
}
