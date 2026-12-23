import { describe, expect, it } from "vitest";
import type { FileChange, FileDiff } from "@/lib/api";
import { buildStackedReviewModel } from "@/features/review/stacked-review/stackedReviewRows";
import { stackedNavStops } from "./stackedHunkNav";
import {
  createInitialStackedNavState,
  deriveStackedNavState,
  hasSettledPendingJump,
  StackedNavActionType,
  stackedNavigationReducer,
  type StackedNavInputs,
} from "./stackedNavigationReducer";

const change = (path: string): FileChange => ({
  path,
  status: "M",
  add: 2,
  del: 0,
  binary: false,
});

const diffWithHunks = (path: string, hunkCount: number): FileDiff => ({
  path,
  status: "M",
  add: hunkCount,
  del: 0,
  binary: false,
  truncated: false,
  hunks: Array.from({ length: hunkCount }, (_, i) => ({
    header: `@@ -${i * 10 + 1} +${i * 10 + 1} @@`,
    lines: [{ kind: "add", oldNo: null, newNo: i * 10 + 1, content: `${path} h${i}` }],
  })),
});

function makeInputs(
  diffs: Record<string, FileDiff>,
  opts: {
    surface?: string;
    selectedFilePath?: string | null;
    fileSelectionRequestId?: number;
    collapsed?: Record<string, boolean>;
    placeholderSizes?: Record<string, number>;
  } = {},
): StackedNavInputs {
  const files = [change("a.ts"), change("b.ts"), change("c.ts")];
  const model = buildStackedReviewModel(
    files,
    opts.collapsed ?? {},
    diffs,
    new Set(),
    opts.placeholderSizes ?? {},
  );
  return {
    surface: opts.surface ?? "commit:c1",
    selectedFilePath: opts.selectedFilePath ?? null,
    fileSelectionRequestId: opts.fileSelectionRequestId ?? 0,
    stops: stackedNavStops(model),
    headerIndexByPath: model.headerIndexByPath,
  };
}

describe("stackedNavigationReducer & deriveStackedNavState", () => {
  it("anchors initial navigation to selectedFilePath and invalidates stale epochs on sidebar selection", () => {
    const initial = createInitialStackedNavState("commit:c1", 0);
    const loaded = makeInputs(
      {
        "a.ts": diffWithHunks("a.ts", 2),
        "b.ts": diffWithHunks("b.ts", 1),
        "c.ts": diffWithHunks("c.ts", 2),
      },
      { selectedFilePath: "c.ts", fileSelectionRequestId: 0 },
    );

    const afterStep = stackedNavigationReducer(initial, {
      type: StackedNavActionType.Step,
      direction: 1,
      inputs: loaded,
    });
    expect(afterStep.activeFilePath).toBe("c.ts");

    // Sidebar selects a.ts (requestId 1): derived state immediately resets & anchors to a.ts.
    const afterSidebar = makeInputs(
      {
        "a.ts": diffWithHunks("a.ts", 2),
        "b.ts": diffWithHunks("b.ts", 1),
        "c.ts": diffWithHunks("c.ts", 2),
      },
      { selectedFilePath: "a.ts", fileSelectionRequestId: 1 },
    );
    const derived = deriveStackedNavState(afterStep, afterSidebar);
    expect(derived.activeKey).toBeNull();
    expect(derived.anchorFilePath).toBe("a.ts");
    expect(derived.scrollToKey).toBeNull();

    const steppedFromSidebar = stackedNavigationReducer(afterStep, {
      type: StackedNavActionType.Step,
      direction: 1,
      inputs: afterSidebar,
    });
    expect(steppedFromSidebar.activeFilePath).toBe("a.ts");
  });

  it("queues rapid steps on an unloaded file and settles once via Settle", () => {
    const initial = createInitialStackedNavState("commit:c1", 0);
    const unloadedC = makeInputs({ "a.ts": diffWithHunks("a.ts", 1) });

    // Backward jump lands on unloaded c.ts; second backward step queues [-1].
    const s1 = stackedNavigationReducer(initial, {
      type: StackedNavActionType.Step,
      direction: -1,
      inputs: unloadedC,
    });
    expect(s1.pending?.filePath).toBe("c.ts");
    expect(hasSettledPendingJump(s1, unloadedC)).toBe(false);

    const s2 = stackedNavigationReducer(s1, {
      type: StackedNavActionType.Step,
      direction: -1,
      inputs: unloadedC,
    });
    expect(s2.pending?.queuedSteps).toEqual([-1]);

    // Once c.ts resolves with 2 hunks, Settle consumes pending and lands on hunk 0.
    const loadedC = makeInputs({
      "a.ts": diffWithHunks("a.ts", 1),
      "c.ts": diffWithHunks("c.ts", 2),
    });
    expect(hasSettledPendingJump(s2, loadedC)).toBe(true);
    const settled = stackedNavigationReducer(s2, {
      type: StackedNavActionType.Settle,
      inputs: loadedC,
    });
    expect(settled.activeFilePath).toBe("c.ts");
    expect(settled.activeKey).toContain("h0");
    expect(settled.pending).toBeNull();
    expect(settled.requestId).toBe(s2.requestId + 1);
    expect(hasSettledPendingJump(settled, loadedC)).toBe(false);
  });

  it("consumes pending once so collapsing or evicting the target later cannot resurrect it", () => {
    const initial = createInitialStackedNavState("commit:c1", 0);
    const unloadedB = makeInputs({ "a.ts": diffWithHunks("a.ts", 1) });

    // Step forward from a.ts onto unloaded b.ts.
    const atA = stackedNavigationReducer(initial, {
      type: StackedNavActionType.Step,
      direction: 1,
      inputs: unloadedB,
    });
    const pendingB = stackedNavigationReducer(atA, {
      type: StackedNavActionType.Step,
      direction: 1,
      inputs: unloadedB,
    });
    expect(pendingB.pending?.filePath).toBe("b.ts");

    // b.ts finishes loading and settles.
    const loadedB = makeInputs({
      "a.ts": diffWithHunks("a.ts", 1),
      "b.ts": diffWithHunks("b.ts", 2),
    });
    const settled = stackedNavigationReducer(pendingB, {
      type: StackedNavActionType.Settle,
      inputs: loadedB,
    });
    expect(settled.activeFilePath).toBe("b.ts");
    expect(settled.pending).toBeNull();

    // Collapsing b.ts must not reinterpret the old pending jump or focus a.ts.
    const collapsedB = makeInputs(
      { "a.ts": diffWithHunks("a.ts", 1), "b.ts": diffWithHunks("b.ts", 2) },
      { collapsed: { "b.ts": true } },
    );
    const afterCollapse = deriveStackedNavState(settled, collapsedB);
    expect(afterCollapse.activeFilePath).toBe("b.ts");
    expect(afterCollapse.scrollToIndex).toBeNull();
    expect(afterCollapse.pending).toBeNull();

    // Evicting b.ts back to a placeholder must not resurrect pending B.
    const evictedB = makeInputs(
      { "a.ts": diffWithHunks("a.ts", 1) },
      { placeholderSizes: { "b.ts": 120 } },
    );
    const afterEviction = deriveStackedNavState(settled, evictedB);
    expect(afterEviction.pending).toBeNull();
    expect(afterEviction.pendingFilePath).toBeNull();
    expect(hasSettledPendingJump(settled, evictedB)).toBe(false);
  });
});
