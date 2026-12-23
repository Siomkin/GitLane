import { describe, expect, it } from "vitest";

import {
  activeCommittedFilePath,
  activeRepoFilePath,
  activeWorkingFilePath,
  centerViewInputOf,
  deriveCenterView,
  workingFileCursorPath,
  type CenterViewInput,
  type CenterViewKey,
} from "./centerView";

/** Baseline: history tab, nothing overlaid — the default view. */
const base: CenterViewInput = {
  inConflict: false,
  leftTab: "history",
  comparing: false,
  fileHistoryOpen: false,
  stackedReviewOpen: false,
  fileViewOpen: false,
  changesAll: false,
  selectedFileSource: null,
};

describe("deriveCenterView", () => {
  it.each(["diff", "file", undefined] as const)("routes the %s file surface in Changes", (surface) => {
    const input = centerViewInputOf(
      {
        operation: null,
        compare: null,
        fileHistory: null,
        selectedFile: { path: "a.ts", source: "unstaged" },
        fileView: { surface, path: "a.ts", loading: false, content: null, error: null },
      },
      { leftTab: "changes", stackedReview: null, changesAll: false, conflictMinimized: null },
    );
    expect(deriveCenterView(input)).toBe(surface === "diff" ? "review" : "file");
  });

  it("defaults to the history graph", () => {
    expect(deriveCenterView(base)).toBe("history");
  });

  it("lets an active operation supersede every other view", () => {
    // Conflict resolution blocks the repo — it must win over any tab/overlay.
    expect(
      deriveCenterView({
        ...base,
        inConflict: true,
        leftTab: "pulls",
        comparing: true,
        stackedReviewOpen: true,
        selectedFileSource: "commit",
      }),
    ).toBe("conflict");
  });

  it("lets the user browse the repo while that operation's workspace is minimized", () => {
    const view = (kind: string) =>
      deriveCenterView(
        centerViewInputOf(
          {
            operation: { kind: "merge", canSkip: false, files: [] },
            compare: null,
            fileHistory: null,
            selectedFile: null,
            fileView: null,
          },
          { leftTab: "history", stackedReview: null, changesAll: false, conflictMinimized: { kind, drafts: {} } },
        ),
      );
    expect(view("merge")).toBe("history");
    // Minimizing one operation must not hide the next one.
    expect(view("rebase")).toBe("conflict");
  });

  it("shows the PR detail on the pulls tab", () => {
    expect(deriveCenterView({ ...base, leftTab: "pulls" })).toBe("pulls");
  });

  it("raises a history inspection over the pulls tab and the stacked review", () => {
    expect(deriveCenterView({ ...base, comparing: true })).toBe("inspect");
    expect(deriveCenterView({ ...base, fileHistoryOpen: true, stackedReviewOpen: true })).toBe(
      "inspect",
    );
  });

  it("raises the stacked review over the tab views", () => {
    expect(deriveCenterView({ ...base, stackedReviewOpen: true, leftTab: "changes" })).toBe(
      "stacked",
    );
  });

  it("raises an open repository file over the tab views, below the overlays", () => {
    expect(deriveCenterView({ ...base, fileViewOpen: true })).toBe("file");
    expect(deriveCenterView({ ...base, fileViewOpen: true, leftTab: "changes" })).toBe("file");
    // A stacked review opened later shows on top (openRepoFile closes it for
    // the reverse order), and a history inspection outranks both.
    expect(deriveCenterView({ ...base, fileViewOpen: true, stackedReviewOpen: true })).toBe("stacked");
    expect(deriveCenterView({ ...base, fileViewOpen: true, comparing: true })).toBe("inspect");
  });

  it("splits the changes tab into all-files vs single-file review", () => {
    expect(deriveCenterView({ ...base, leftTab: "changes", changesAll: true })).toBe("changes");
    expect(deriveCenterView({ ...base, leftTab: "changes", changesAll: false })).toBe("review");
  });

  it("reviews a committed file in place of the graph on the history tab", () => {
    expect(deriveCenterView({ ...base, selectedFileSource: "commit" })).toBe("review-commit");
  });

  it("keeps the graph for a working-tree file selection (the inspector shows it)", () => {
    expect(deriveCenterView({ ...base, selectedFileSource: "staged" })).toBe("history");
    expect(deriveCenterView({ ...base, selectedFileSource: "unstaged" })).toBe("history");
  });
});

const NON_REVIEW_VIEWS: CenterViewKey[] = [
  "history",
  "changes",
  "file",
  "stacked",
  "inspect",
  "pulls",
  "conflict",
  "review-commit",
];

describe("activeCommittedFilePath", () => {
  it("returns the path only when review-commit owns the center pane with a commit file", () => {
    expect(activeCommittedFilePath("review-commit", { path: "a.ts", source: "commit" })).toBe("a.ts");
    expect(activeCommittedFilePath("review-commit", null)).toBeNull();
    expect(activeCommittedFilePath("review-commit", { path: "a.ts", source: "unstaged" })).toBeNull();
    expect(activeCommittedFilePath("review-commit", { path: "a.ts", source: "staged" })).toBeNull();
  });

  it.each<CenterViewKey>(["history", "file", "stacked", "inspect", "pulls", "conflict", "review", "changes"])(
    "returns null when %s covers the committed diff",
    (view) => {
      expect(activeCommittedFilePath(view, { path: "a.ts", source: "commit" })).toBeNull();
    },
  );
});

describe("activeWorkingFilePath", () => {
  it.each(NON_REVIEW_VIEWS)("returns null when %s owns the center pane (no pre-highlight on graph or overlays)", (view) => {
    expect(activeWorkingFilePath(view, { path: "a.ts", source: "unstaged" })).toBeNull();
    expect(activeWorkingFilePath(view, { path: "a.ts", source: "unstaged" }, "unstaged")).toBeNull();
    expect(activeWorkingFilePath(view, { path: "a.ts", source: "staged" }, "staged")).toBeNull();
  });

  it("requires a working-tree source when review owns the center pane", () => {
    expect(activeWorkingFilePath("review", null)).toBeNull();
    expect(activeWorkingFilePath("review", { path: "a.ts", source: "commit" })).toBeNull();
  });

  it("matches only the active bucket in Staging-area view", () => {
    expect(activeWorkingFilePath("review", { path: "a.ts", source: "unstaged" }, "unstaged")).toBe("a.ts");
    expect(activeWorkingFilePath("review", { path: "a.ts", source: "unstaged" }, "staged")).toBeNull();
    expect(activeWorkingFilePath("review", { path: "a.ts", source: "staged" }, "staged")).toBe("a.ts");
    expect(activeWorkingFilePath("review", { path: "a.ts", source: "staged" }, "unstaged")).toBeNull();
  });

  it("matches either working bucket in Include view (no bucket argument)", () => {
    expect(activeWorkingFilePath("review", { path: "a.ts", source: "unstaged" })).toBe("a.ts");
    expect(activeWorkingFilePath("review", { path: "a.ts", source: "staged" })).toBe("a.ts");
  });
});

describe("workingFileCursorPath", () => {
  it("preserves the working cursor behind overlays that selectFile does not dismiss", () => {
    for (const overlay of ["stacked", "inspect", "conflict"] as const) {
      expect(workingFileCursorPath(overlay, { path: "a.ts", source: "unstaged" }, "unstaged")).toBe("a.ts");
      expect(workingFileCursorPath(overlay, { path: "a.ts", source: "unstaged" }, "staged")).toBeNull();
      expect(workingFileCursorPath(overlay, { path: "a.ts", source: "staged" })).toBe("a.ts");
    }
  });

  it("stays null on graph, all-files, file, and pulls views so arrows enter at the ends", () => {
    for (const view of ["history", "changes", "file", "pulls"] as const) {
      expect(workingFileCursorPath(view, { path: "a.ts", source: "unstaged" }, "unstaged")).toBeNull();
      expect(workingFileCursorPath(view, { path: "a.ts", source: "unstaged" })).toBeNull();
    }
    expect(workingFileCursorPath("review", { path: "a.ts", source: "unstaged" }, "unstaged")).toBe("a.ts");
  });
});

describe("activeRepoFilePath", () => {
  it("matches worktree and commit contexts strictly when view is file", () => {
    expect(activeRepoFilePath("file", { path: "a.ts" }, null)).toBe("a.ts");
    expect(activeRepoFilePath("file", { path: "a.ts", oid: null }, null)).toBe("a.ts");
    expect(activeRepoFilePath("file", { path: "a.ts", oid: "c1" }, "c1")).toBe("a.ts");
    expect(activeRepoFilePath("file", { path: "a.ts", oid: "c1" }, null)).toBeNull();
    expect(activeRepoFilePath("file", { path: "a.ts", oid: null }, "c1")).toBeNull();
    expect(activeRepoFilePath("file", { path: "a.ts", oid: "c1" }, "c2")).toBeNull();
    expect(activeRepoFilePath("file", null, null)).toBeNull();
  });

  it("returns null while inline diff edit or a higher-priority overlay owns the center pane", () => {
    const inlineDiffView = deriveCenterView(
      centerViewInputOf(
        {
          operation: null,
          compare: null,
          fileHistory: null,
          selectedFile: { path: "a.ts", source: "unstaged" },
          fileView: { surface: "diff", path: "a.ts", loading: false, content: null, error: null },
        },
        { leftTab: "changes", stackedReview: null, changesAll: false, conflictMinimized: null },
      ),
    );
    expect(inlineDiffView).toBe("review");
    expect(activeRepoFilePath(inlineDiffView, { path: "a.ts" }, null)).toBeNull();

    for (const overlay of ["stacked", "inspect", "pulls", "conflict"] as const) {
      expect(activeRepoFilePath(overlay, { path: "a.ts" }, null)).toBeNull();
    }
  });
});
