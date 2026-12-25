import { describe, it, expect } from "vitest";
import type { FileChange, WorkingChanges } from "./api";
import { emptyAdvancedState } from "./advancedRepoState";
import {
  changeTotal,
  hasTrackedWorkingChanges,
  summarizeChanges,
  summarizeFiles,
  workingChangeCount,
} from "./changeSummary";

const file = (path: string, status: FileChange["status"]): FileChange => ({
  path,
  status,
  add: 0,
  del: 0,
  binary: false,
});

const changes = (over: Partial<WorkingChanges>): WorkingChanges => ({
  staged: [],
  unstaged: [],
  conflicted: [],
  advanced: emptyAdvancedState,
  ...over,
});

describe("summarizeChanges", () => {
  it("buckets status letters into added / modified / deleted", () => {
    const summary = summarizeChanges(
      changes({
        staged: [file("new.ts", "A"), file("edit.ts", "M"), file("gone.ts", "D")],
        unstaged: [file("untracked.ts", "U")],
      }),
    );
    expect(summary).toEqual({ added: 2, modified: 1, deleted: 1, conflicted: 0 });
  });

  it("folds rename and typechange into modified", () => {
    const summary = summarizeChanges(changes({ staged: [file("a", "R"), file("c", "T")] }));
    expect(summary.modified).toBe(2);
  });

  it("counts a path changed in both index and worktree once", () => {
    const summary = summarizeChanges(
      changes({ staged: [file("dual.ts", "M")], unstaged: [file("dual.ts", "M")] }),
    );
    expect(summary).toEqual({ added: 0, modified: 1, deleted: 0, conflicted: 0 });
  });

  it("ranks a deletion above an add when one path carries both", () => {
    const summary = summarizeChanges(
      changes({ staged: [file("x", "A")], unstaged: [file("x", "D")] }),
    );
    expect(summary).toEqual({ added: 0, modified: 0, deleted: 1, conflicted: 0 });
  });

  it("counts conflicted paths from the conflicted list (status 'C', the real backend shape)", () => {
    const summary = summarizeChanges(changes({ conflicted: [file("c.ts", "C")] }));
    expect(summary).toEqual({ added: 0, modified: 0, deleted: 0, conflicted: 1 });
  });

  it("conflicted outranks a stray duplicate entry for the same path", () => {
    const summary = summarizeChanges(
      changes({ unstaged: [file("c.ts", "M")], conflicted: [file("c.ts", "C")] }),
    );
    expect(summary).toEqual({ added: 0, modified: 0, deleted: 0, conflicted: 1 });
  });

  it("changeTotal sums every bucket", () => {
    expect(changeTotal({ added: 2, modified: 14, deleted: 1, conflicted: 0 })).toBe(17);
  });
});

describe("summarizeFiles", () => {
  it("buckets a flat range diff's net statuses (rename/typechange → modified)", () => {
    const summary = summarizeFiles([
      file("new.ts", "A"),
      file("edit.ts", "M"),
      file("moved.ts", "R"),
      file("kind.ts", "T"),
      file("gone.ts", "D"),
    ]);
    expect(summary).toEqual({ added: 1, modified: 3, deleted: 1, conflicted: 0 });
  });

  it("counts a duplicated path once, keeping the higher-ranked status", () => {
    const summary = summarizeFiles([file("x", "A"), file("x", "D")]);
    expect(summary).toEqual({ added: 0, modified: 0, deleted: 1, conflicted: 0 });
  });

  it("is empty for an empty list", () => {
    expect(summarizeFiles([])).toEqual({ added: 0, modified: 0, deleted: 0, conflicted: 0 });
  });
});

describe("workingChangeCount", () => {
  it("counts a partly staged file once, as the toolbar does", () => {
    // One file with a staged hunk and an unstaged hunk: the hand-off dialog used
    // to say "2 uncommitted changes" for it.
    const partly = changes({ staged: [file("a.ts", "M")], unstaged: [file("a.ts", "M")] });
    expect(workingChangeCount(partly)).toBe(1);
    expect(workingChangeCount(changes({}))).toBe(0);
  });
});

describe("hasTrackedWorkingChanges", () => {
  it("ignores untracked-only files while flagging staged, tracked unstaged, and conflicted changes", () => {
    expect(hasTrackedWorkingChanges(changes({}))).toBe(false);
    expect(hasTrackedWorkingChanges(changes({ unstaged: [file("notes.tmp", "U")] }))).toBe(false);
    expect(hasTrackedWorkingChanges(changes({ unstaged: [file("a.ts", "M")] }))).toBe(true);
    expect(hasTrackedWorkingChanges(changes({ staged: [file("b.ts", "A")] }))).toBe(true);
    expect(hasTrackedWorkingChanges(changes({ conflicted: [file("c.ts", "C")] }))).toBe(true);
  });
});
