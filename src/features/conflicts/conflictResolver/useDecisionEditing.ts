// The decision-editing callbacks: picking a whole side or single lines, writing
// a custom hunk or a whole-file rewrite, applying or typing over the blocks between the
// conflicts, and undoing any of it.
//
// All of them are pure state updaters — no fetches, no effects — so they live apart from the
// content lifecycle they are edited against. A cell holds exactly one choice,
// so superseding a prior kind is just replacing the entry; there is no "clear
// the other maps" step to get wrong. Each choice records the fingerprint of
// the hunk it was made against, which is what later invalidates it if that
// hunk changes on disk (GL-180).

import { useCallback } from "react";
import type { ConflictFileContent } from "@/lib/api";
import type { HunkChoice, LineSelection, WholeDecision } from "@/features/conflicts/conflictModel";
import {
  editsFor,
  pendingBlocks,
  type BlockEdit,
  type FileBlockEdits,
} from "@/features/conflicts/three-way/blockEdits";
import { mergeFileOf, type MergeBlock } from "@/features/conflicts/three-way/mergeBlocks";
import { autoResolutions } from "@/features/conflicts/auto-resolve/autoRules";
import { cell, cellMatcher, dropFileCells, printAt, printsOf, without } from "./keys";

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;

export interface DecisionEditingSetters {
  setSelected: Setter<string | null>;
  setChoices: Setter<Record<string, HunkChoice>>;
  setFileText: Setter<Record<string, { text: string; from: string }>>;
  setBlockEdits: Setter<Record<string, FileBlockEdits>>;
}

export function useDecisionEditing(
  setters: DecisionEditingSetters,
  /** Latest cached content, read at call time so a choice fingerprints the hunk
   * as it stands now rather than as it stood when the callback was created. */
  latestInputs: React.RefObject<{
    cache: Record<string, ConflictFileContent>;
    fileText: Record<string, { text: string; from: string }>;
  }>,
) {
  const { setSelected, setChoices, setFileText, setBlockEdits } = setters;
  const select = useCallback((path: string) => setSelected(path), [setSelected]);

  // A whole-file rewrite replaces every per-hunk choice for this path.
  const dropFileText = useCallback((path: string) => setFileText(without(path)), [setFileText]);

  // Fingerprint of the hunk a choice is being made against, from the content
  // cached at that moment. No print (no cached content / not a conflict hunk)
  // means no choice is recorded: one that can never be fingerprinted could
  // never be validated against disk either.
  const printNow = useCallback(
    (path: string, idx: number) => printAt(latestInputs.current.cache[path], idx),
    [latestInputs],
  );

  const decide = useCallback(
    (path: string, idx: number, decision: WholeDecision) => {
      const print = printNow(path, idx);
      if (print) {
        setChoices((m) => ({ ...m, [cell(path, idx)]: { kind: "whole", decision, print } }));
      }
      dropFileText(path);
    },
    [dropFileText, printNow, setChoices],
  );

  const setLineSelection = useCallback(
    (path: string, idx: number, selection: LineSelection) => {
      const print = printNow(path, idx);
      if (print) {
        setChoices((m) => ({ ...m, [cell(path, idx)]: { kind: "lines", selection, print } }));
      }
      dropFileText(path);
    },
    [dropFileText, printNow, setChoices],
  );

  const setCustomResolution = useCallback(
    (path: string, idx: number, lines: string[]) => {
      const print = printNow(path, idx);
      if (print) {
        setChoices((m) => ({ ...m, [cell(path, idx)]: { kind: "custom", lines, print } }));
      }
      dropFileText(path);
    },
    [dropFileText, printNow, setChoices],
  );

  /** Rewrite one file's block edits, against the text cached right now. */
  const editBlocks = useCallback(
    (path: string, update: (blocks: MergeBlock[], edits: Record<number, BlockEdit>) => Record<number, BlockEdit>) => {
      const content = latestInputs.current.cache[path];
      if (!content) return;
      setBlockEdits((m) => ({
        ...m,
        [path]: {
          from: content.content,
          blocks: update(mergeFileOf(content).blocks, editsFor(m[path], content)),
        },
      }));
      dropFileText(path);
    },
    [dropFileText, latestInputs, setBlockEdits],
  );

  const setBlockEdit = useCallback(
    (path: string, idx: number, edit: BlockEdit | null) =>
      editBlocks(path, (_, edits) => {
        const next = { ...edits };
        if (edit) next[idx] = edit;
        else delete next[idx];
        return next;
      }),
    [editBlocks],
  );

  const applyPending = useCallback(
    (path: string, side?: "left" | "right") =>
      editBlocks(path, (blocks, edits) => {
        const next = { ...edits };
        for (const idx of pendingBlocks(blocks, edits)) {
          if (!side || blocks[idx].kind === side) next[idx] = { kind: "apply" };
        }
        return next;
      }),
    [editBlocks],
  );

  const takeAll = useCallback(
    (path: string, decision: "ours" | "theirs") => {
      const content = latestInputs.current.cache[path];
      if (!content) return;
      const prints = printsOf(path, content);
      setChoices((m) => {
        const next = { ...m };
        for (const [key, print] of Object.entries(prints)) next[key] ??= { kind: "whole", decision, print };
        return next;
      });
      applyPending(path, decision === "ours" ? "left" : "right");
    },
    [applyPending, latestInputs, setChoices],
  );

  const autoResolve = useCallback(
    (path: string) => {
      const { cache, fileText } = latestInputs.current;
      const content = cache[path];
      // An agent's whole-file rewrite is waiting for review: not ours to replace.
      if (!content || fileText[path]) return;
      const prints = printsOf(path, content);
      setChoices((m) => {
        const next = { ...m };
        for (const { regionIdx, rule, decision } of autoResolutions(content)) {
          const key = cell(path, regionIdx);
          next[key] ??= { kind: "whole", decision, print: prints[key], auto: rule };
        }
        return next;
      });
    },
    [latestInputs, setChoices],
  );

  const undoAuto = useCallback(
    (path: string) => {
      const isCell = cellMatcher(path);
      setChoices((m) =>
        Object.fromEntries(
          Object.entries(m).filter(([key, choice]) => !(isCell(key) && choice.kind === "whole" && choice.auto)),
        ),
      );
    },
    [setChoices],
  );

  const setFileResolution = useCallback(
    (path: string, text: string, from: string) => {
      setChoices(dropFileCells(path));
      setBlockEdits(without(path));
      setFileText((f) => ({ ...f, [path]: { text, from } }));
    },
    [setBlockEdits, setChoices, setFileText],
  );

  const undo = useCallback(
    (path: string, idx: number) => {
      setChoices(without(cell(path, idx)));
      dropFileText(path);
    },
    [dropFileText, setChoices],
  );

  const resetFile = useCallback(
    (path: string) => {
      setChoices(dropFileCells(path));
      setBlockEdits(without(path));
      dropFileText(path);
    },
    [dropFileText, setBlockEdits, setChoices],
  );

  return {
    select,
    decide,
    setLineSelection,
    setCustomResolution,
    setBlockEdit,
    applyPending,
    takeAll,
    autoResolve,
    undoAuto,
    setFileResolution,
    undo,
    resetFile,
  };
}
