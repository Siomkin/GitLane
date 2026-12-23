// The conflict workspace's view model (GL-179): everything the workspace view
// renders, derived from the operation + the resolver facade through the pure
// `conflictWorkspaceModel` functions with clean, validated hook dependencies.
// No store or IPC access here — the container owns store/API wiring.

import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { OperationFile, OperationState } from "@/store/repo";
import type { HunkChoice, Region } from "@/features/conflicts/conflictModel";
import {
  editedRegions,
  editsFor,
  pendingBlocks,
  type BlockEdit,
} from "@/features/conflicts/three-way/blockEdits";
import { mergeFileOf, type MergeFile } from "@/features/conflicts/three-way/mergeBlocks";
import type { ConflictResolver } from "@/features/conflicts/useConflictResolver";
import {
  fileCells,
  fileResolutionState,
  nextUnresolved,
  resolvedTextFor,
  sideLabels,
  stageAllEligible,
  type FileResolutionState,
} from "./conflictWorkspaceModel";
import { useSplitModel, type SplitModel } from "./useSplitModel";
import { useThreeWayModel, type ThreeWayModel } from "./useThreeWayModel";

/** Stable stand-in while no operation is active — `files` feeds memo inputs, so
 * its no-operation fallback must not change identity per render (GL-178). */
const NO_FILES: OperationState["files"] = [];
const NO_MERGE: MergeFile = { regions: [], blocks: [] };
const NO_EDITS: Record<number, BlockEdit> = {};

export interface ConflictWorkspaceModel {
  files: OperationState["files"];
  total: number;
  resolvedCount: number;
  unresolved: number;
  allResolved: boolean;
  selectedFile: OperationFile | null;
  /** The selected path ("" before any selection) — the decision-map key. */
  path: string;
  oursSub: string;
  theirsSub: string;
  /** The file as Inline and Side by side show it: git's markers, with typed-over lines in. */
  regions: Region[];
  /** The one choice recorded for a hunk, if any (whole side or custom text). */
  choiceFor: (idx: number) => HunkChoice | undefined;
  threeWay: ThreeWayModel;
  split: SplitModel;
  /** The selected file's resolution flags (staging gates, editor chrome). */
  state: FileResolutionState;
  canStageAll: boolean;
  /** Another unresolved file is waiting after the selected one. */
  hasNext: boolean;
  /** Merged text for one file when fully decided, else null (stage-all's
   * render-snapshot pre-filter; the write itself re-plans against fresh
   * content via `stagePlanFor`). */
  resolvedTextFor: (file: OperationFile) => string | null;
}

export function useConflictWorkspaceModel(
  operation: OperationState | null,
  headBranch: string | null,
  resolver: ConflictResolver,
): ConflictWorkspaceModel {
  useTranslation("conflicts");
  const files = operation?.files ?? NO_FILES;
  const total = files.length;
  const resolvedCount = files.filter((f) => f.resolved).length;
  const unresolved = total - resolvedCount;
  const allResolved = total === 0 || files.every((f) => f.resolved);

  const selectedFile = files.find((f) => f.path === resolver.selected) ?? null;
  const path = resolver.selected ?? "";
  const { oursSub, theirsSub } = sideLabels(operation?.kind ?? null, headBranch);

  // Cut the selected text file into regions and blocks (the editors are painters
  // over these). Non-text / unloaded files yield none.
  const content = resolver.content;
  const file = selectedFile?.kind === "text" && content ? mergeFileOf(content) : NO_MERGE;

  // Per-file lookups for the selected path, off the stable facade's slices so
  // every memo lists exactly what it reads (GL-178/GL-179).
  const { contentFor, choices, fileText, blockEdits, mode } = resolver;
  // The parts travel together into every staging derivation; one memo keeps
  // their combined identity as tight as the parts (GL-178).
  const resolutions = useMemo(
    () => ({ choices, fileText, blockEdits, mode }),
    [choices, fileText, blockEdits, mode],
  );
  const fileChoices = useMemo(() => fileCells(file.regions, choices, path), [file, choices, path]);
  const choiceFor = useCallback((idx: number) => fileChoices[idx], [fileChoices]);
  const edits = content ? editsFor(blockEdits[path], content) : NO_EDITS;
  const regions = useMemo(
    () => (content && file !== NO_MERGE ? editedRegions(content, edits) : file.regions),
    [content, file, edits],
  );

  const override = fileText[path];
  const rewrite = content && override?.from === content.content ? override.text : null;
  const pending = mode === "three-way" ? pendingBlocks(file.blocks, edits).length : 0;
  const state = useMemo(
    () => fileResolutionState(selectedFile, content, file.regions, fileChoices, rewrite !== null, pending),
    [selectedFile, content, file, fileChoices, rewrite, pending],
  );
  const threeWay = useThreeWayModel({ path, content, file, choices: fileChoices, edits, rewrite, resolver });

  const split = useSplitModel({ path, regions, choices: fileChoices, active: mode === "split", resolver });

  const canStageAll = useMemo(
    () => stageAllEligible(files, contentFor, resolutions),
    [files, contentFor, resolutions],
  );

  return {
    files,
    total,
    resolvedCount,
    unresolved,
    allResolved,
    selectedFile,
    path,
    oursSub,
    theirsSub,
    regions,
    choiceFor,
    threeWay,
    split,
    state,
    canStageAll,
    hasNext: nextUnresolved(files, path) !== null,
    // Kind-gated like stageAllEligible: stale cached text must never stage
    // over a file a refresh reclassified as binary/deleted (GL-179 review).
    resolvedTextFor: (file) =>
      file.kind === "text" ? resolvedTextFor(contentFor(file.path), file.path, resolutions) : null,
  };
}
