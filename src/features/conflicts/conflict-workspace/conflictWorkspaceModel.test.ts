// Focused tests for the pure conflict-workspace model (GL-179): label
// derivation, per-file cell mapping, stage readiness, the next file and drafts,
// and the selected file's resolution flags.
import { describe, expect, it } from "vitest";

import {
  fileCells,
  fileResolutionState,
  nextUnresolved,
  draftProgress,
  resolvedTextFor,
  sideLabels,
  stageAllEligible,
  stagePlanFor,
  type Resolutions,
} from "./conflictWorkspaceModel";
import {
  hunkFingerprint,
  parseConflict,
  type ConflictRegion,
  type HunkChoice,
  type WholeDecision,
} from "@/features/conflicts/conflictModel";
import type { ConflictFileContent } from "@/lib/api";
import type { OperationFile } from "@/store/repo";

/** The resolver's state, defaulted — each test names only what it sets. */
const res = (over: Partial<Resolutions> = {}): Resolutions => ({
  choices: {},
  fileText: {},
  blockEdits: {},
  mode: "three-way",
  ...over,
});

const MARKERS = "start\n<<<<<<< HEAD\nour line\n=======\ntheir line\n>>>>>>> feat\nend\n";
const regions = parseConflict(MARKERS);
const cfIdx = regions.findIndex((r) => r.kind === "cf");
const cf = regions[cfIdx] as ConflictRegion;
// Choices default to the fingerprint of MARKERS' hunk — the print a choice
// made against that hunk carries (recorded by the resolver).
const whole = (decision: WholeDecision, print = hunkFingerprint(cf)): HunkChoice => ({
  kind: "whole",
  decision,
  print,
});
const custom = (ls: string[], print = hunkFingerprint(cf)): HunkChoice => ({
  kind: "custom",
  lines: ls,
  print,
});

/** Loaded content without the index stages, so nothing outside a hunk is pending. */
const content = (text: string, binary = false): ConflictFileContent => ({
  path: "a.txt", content: text, binary, tooLarge: false, base: null, ours: null, theirs: null,
});

const textFile = (path: string, resolved = false): OperationFile => ({
  path,
  kind: "text",
  deletedSide: "",
  resolved,
});

describe("sideLabels", () => {
  it("labels a merge with the head branch", () => {
    expect(sideLabels("merge", "main")).toEqual({
      oursSub: "main (ours)",
      theirsSub: "incoming (theirs)",
    });
  });

  it("falls back to 'current' without a head branch", () => {
    expect(sideLabels("merge", null).oursSub).toBe("current (ours)");
  });

  it("inverts the framing for a rebase (git swaps ours/theirs)", () => {
    expect(sideLabels("rebase", "main")).toEqual({
      oursSub: "rebased onto (ours)",
      theirsSub: "your commit (theirs)",
    });
  });

  it("labels unmerged conflicts with the head branch and incoming changes", () => {
    expect(sideLabels("unmerged", "main")).toEqual({
      oursSub: "main (ours)",
      theirsSub: "incoming (theirs)",
    });
  });

  it("labels a handoff carry's replayed changes", () => {
    expect(sideLabels("carry", "feat").theirsSub).toBe("carried changes (theirs)");
  });
});

describe("fileCells", () => {
  it("maps only the file's present keys onto hunk indexes", () => {
    const all = { [`a.txt::${cfIdx}`]: "ours", "b.txt::0": "theirs" } as const;
    expect(fileCells(regions, all, "a.txt")).toEqual({ [cfIdx]: "ours" });
    expect(fileCells(regions, all, "c.txt")).toEqual({});
  });
});

describe("resolvedTextFor / stageAllEligible", () => {

  it("returns null while a hunk is undecided, the merged text once decided", () => {
    expect(resolvedTextFor(content(MARKERS), "a.txt", res())).toBeNull();
    expect(
      resolvedTextFor(content(MARKERS), "a.txt", res({ choices: { [`a.txt::${cfIdx}`]: whole("ours") } })),
    ).toBe("start\nour line\nend\n");
  });

  it("treats marker-free content as ready to stage as-is", () => {
    expect(resolvedTextFor(content("plain\n"), "a.txt", res())).toBe("plain\n");
  });

  it("never fabricates text for unloaded or binary content", () => {
    expect(resolvedTextFor(undefined, "a.txt", res())).toBeNull();
    expect(resolvedTextFor(content(MARKERS, true), "a.txt", res())).toBeNull();
  });

  it("treats a choice whose hunk print no longer matches as undecided (GL-180)", () => {
    const changed = content(MARKERS.replace("our line", "our line edited"));
    // The choice was made against the original hunk — against the changed one
    // it must not assemble a merge…
    expect(
      resolvedTextFor(changed, "a.txt", res({ choices: { [`a.txt::${cfIdx}`]: whole("ours") } })),
    ).toBeNull();
  });

  it("stageAllEligible needs one unstaged file that is fully decided", () => {
    const files = [textFile("a.txt"), textFile("b.txt")];
    const contentFor = (path: string) => (path === "a.txt" ? content(MARKERS) : undefined);
    expect(stageAllEligible(files, contentFor, res())).toBe(false);
    expect(
      stageAllEligible(files, contentFor, res({ choices: { [`a.txt::${cfIdx}`]: whole("ours") } })),
    ).toBe(true);
    // A staged file no longer counts, even though its choices would resolve it.
    expect(
      stageAllEligible([textFile("a.txt", true)], contentFor, res({ choices: { [`a.txt::${cfIdx}`]: whole("ours") } })),
    ).toBe(false);
  });

  it("stale cached text never qualifies a file reclassified binary/deleted", () => {
    // A refresh reclassified a.txt (kind changed) while decided text content
    // sits in the cache — it must not be eligible, or Stage all would git-add
    // stale text over the binary/deleted worktree state.
    const decided = { [`a.txt::${cfIdx}`]: whole("ours") };
    const contentFor = () => content("plain resolved\n");
    const binaryKind: OperationFile = { path: "a.txt", kind: "binary", deletedSide: "", resolved: false };
    const deletedKind: OperationFile = { path: "a.txt", kind: "deleted", deletedSide: "ours", resolved: false };
    expect(stageAllEligible([binaryKind], contentFor, res({ choices: decided }))).toBe(false);
    expect(stageAllEligible([deletedKind], contentFor, res({ choices: decided }))).toBe(false);
  });
});

describe("stagePlanFor (GL-180)", () => {
  const decided = { [`a.txt::${cfIdx}`]: whole("ours") };

  it("writes the validated merge for a decided text file", () => {
    expect(stagePlanFor(textFile("a.txt"), content(MARKERS), res({ choices: decided }))).toEqual({
      action: "write",
      text: "start\nour line\nend\n",
    });
  });

  it("stages a marker-free disk copy as-is (per-file Mark resolved parity)", () => {
    expect(stagePlanFor(textFile("a.txt"), content("resolved outside\n"), res({ choices: decided }))).toEqual(
      { action: "stageAsIs" },
    );
  });

  it("skips when the hunks changed on disk since the decision", () => {
    const changed = content(MARKERS.replace("our line", "our line edited"));
    expect(stagePlanFor(textFile("a.txt"), changed, res({ choices: decided }))).toEqual({
      action: "skip",
    });
  });

  it("skips reclassified, already-resolved, missing, and unreadable files", () => {
    const binaryKind: OperationFile = { path: "a.txt", kind: "binary", deletedSide: "", resolved: false };
    expect(stagePlanFor(binaryKind, content(MARKERS), res({ choices: decided })).action).toBe("skip");
    expect(stagePlanFor(textFile("a.txt", true), content(MARKERS), res({ choices: decided })).action).toBe("skip");
    expect(stagePlanFor(undefined, content(MARKERS), res({ choices: decided })).action).toBe("skip");
    expect(stagePlanFor(textFile("a.txt"), null, res({ choices: decided })).action).toBe("skip");
    expect(stagePlanFor(textFile("a.txt"), content("", true), res({ choices: decided })).action).toBe("skip");
  });
});

describe("fileResolutionState", () => {
  const loaded = content(MARKERS);

  it("reports an undecided text file as unresolved", () => {
    const s = fileResolutionState(textFile("a.txt"), loaded, regions, {});
    expect(s).toMatchObject({ totalHunks: 1, decided: 0, resolved: false, staged: false });
  });

  it("reports a fully decided file as resolved", () => {
    const s = fileResolutionState(textFile("a.txt"), loaded, regions, { [cfIdx]: whole("ours") });
    expect(s).toMatchObject({ decided: 1, resolved: true });
  });

  it("counts marker-free loaded content as resolved (stage as-is)", () => {
    const s = fileResolutionState(
      textFile("a.txt"),
      content("plain\n"),
      parseConflict("plain\n"),
      {},
    );
    expect(s).toMatchObject({ noMarkers: true, resolved: true, totalHunks: 0 });
  });

  it("flags text-classified files with binary content for the whole-file picker", () => {
    const s = fileResolutionState(
      textFile("a.txt"),
      content("", true),
      [],
      {},
    );
    expect(s).toMatchObject({ binary: true, wholeFile: true, noMarkers: false });
  });

  it("treats modify/delete conflicts as whole-file", () => {
    const deleted: OperationFile = { path: "gone.txt", kind: "deleted", deletedSide: "ours", resolved: false };
    expect(fileResolutionState(deleted, null, [], {})).toMatchObject({
      wholeFile: true,
      binary: false,
    });
  });

  it("marks malformed markers and keeps the file unresolved", () => {
    const bad = parseConflict("x\n<<<<<<< HEAD\nours\n=======\ntheirs\n"); // truncated hunk
    const s = fileResolutionState(
      textFile("a.txt"),
      content(""),
      bad,
      {},
    );
    expect(s.malformed).toBe(true);
    expect(s.resolved).toBe(false);
  });

  it("reports a staged file as resolved regardless of local choices", () => {
    const s = fileResolutionState(textFile("a.txt", true), loaded, regions, {});
    expect(s).toMatchObject({ staged: true, resolved: true });
  });

  it("treats a matching whole-file rewrite as fully resolved", () => {
    const s = fileResolutionState(textFile("a.txt"), loaded, regions, {}, true);
    expect(s).toMatchObject({ decided: 1, resolved: true });
  });
});

describe("custom resolutions in staging", () => {
  const text = ["ctx", "<<<<<<< HEAD", "a", "=======", "b", ">>>>>>> x", "end", ""].join("\n");
  const loaded = content(text);
  const regions = parseConflict(text);
  const print = hunkFingerprint(regions[1] as ConflictRegion);

  it("stages the custom text a rewritten hunk was resolved with", () => {
    expect(
      resolvedTextFor(loaded, "f.ts", res({ choices: { "f.ts::1": custom(["merged"], print) } })),
    ).toBe("ctx\nmerged\nend\n");
  });

  it("drops a custom resolution whose hunk changed on disk", () => {
    // Stale fingerprint → the choice no longer applies, so nothing is ready.
    expect(
      resolvedTextFor(loaded, "f.ts", res({ choices: { "f.ts::1": custom(["merged"], "stale") } })),
    ).toBeNull();
  });

  it("stages a whole-file rewrite that still matches the conflicted body", () => {
    expect(
      resolvedTextFor(loaded, "f.ts", res({ fileText: { "f.ts": { text: "rewritten\n", from: text } } })),
    ).toBe("rewritten\n");
    expect(
      resolvedTextFor(loaded, "f.ts", res({ fileText: {
        "f.ts": { text: "rewritten\n", from: "stale" },
      } })),
    ).toBeNull();
  });
});

describe("one-side changes in staging", () => {
  // Theirs also added "extra" after "end": git merged it, and Yours never had it.
  const loaded: ConflictFileContent = {
    ...content(`${MARKERS}mid\nextra\n`),
    base: "start\nold\nend\nmid\n",
    ours: "start\nour line\nend\nmid\n",
    theirs: "start\ntheir line\nend\nmid\nextra\n",
  };
  const choices = { [`a.txt::${cfIdx}`]: whole("ours") };
  const edited = (blocks: Resolutions["blockEdits"][string]["blocks"], from = loaded.content) => ({
    "a.txt": { from, blocks },
  });
  const extra = 3;

  it("holds the three-way view back until each is applied or ignored", () => {
    expect(resolvedTextFor(loaded, "a.txt", res({ choices }))).toBeNull();
    expect(resolvedTextFor(loaded, "a.txt", res({ choices, blockEdits: edited({ [extra]: { kind: "apply" } }) }))).toBe(
      "start\nour line\nend\nmid\nextra\n",
    );
    expect(resolvedTextFor(loaded, "a.txt", res({ choices, blockEdits: edited({ [extra]: { kind: "ignore" } }) }))).toBe(
      "start\nour line\nend\nmid\n",
    );
  });

  it("stages git's merge of them from Inline", () => {
    expect(resolvedTextFor(loaded, "a.txt", res({ choices, mode: "inline" }))).toBe(
      "start\nour line\nend\nmid\nextra\n",
    );
  });

  it("never stages over text typed against another version of the file", () => {
    const blockEdits = edited({ 0: { kind: "custom", lines: ["typed"] } }, "older");
    expect(stagePlanFor(textFile("a.txt"), loaded, res({ choices, blockEdits })).action).toBe("skip");
    expect(stagePlanFor(textFile("a.txt"), content("clean\n"), res({ blockEdits })).action).toBe("skip");
  });
});

describe("nextUnresolved", () => {
  const files = [textFile("a"), textFile("b", true), textFile("c")];
  it("goes down the list, wraps, and stops when nothing is left", () => {
    expect(nextUnresolved(files, "a")).toBe("c");
    expect(nextUnresolved(files, "c")).toBe("a");
    expect(nextUnresolved([textFile("a"), textFile("b", true)], "a")).toBeNull();
  });
});

describe("draftProgress", () => {
  it("reports only files with unstaged work", () => {
    const files = [textFile("a.txt"), textFile("b.txt"), textFile("c.txt", true)];
    const choices = { [`a.txt::${cfIdx}`]: whole("ours"), "c.txt::1": whole("ours") };
    expect(draftProgress(files, () => content(MARKERS), res({ choices }))).toEqual({
      "a.txt": { decided: 1, total: 1 },
    });
    // The content was evicted: there is a draft, but nothing to count against.
    expect(draftProgress(files, () => undefined, res({ choices }))["a.txt"].total).toBe(0);
  });
});
