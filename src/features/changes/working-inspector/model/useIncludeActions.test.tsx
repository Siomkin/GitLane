import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileChange, WorkingChanges } from "@/lib/api";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { useRepo } from "@/store/repo";
import { includeRows } from "@/features/review/working-rows/includeList";
import { useIncludeActions } from "./useIncludeActions";

const f = (path: string, status: FileChange["status"] = "M"): FileChange => ({
  path,
  status,
  add: 1,
  del: 0,
  binary: false,
});

const stagePaths = vi.fn(async () => {});
const unstagePaths = vi.fn(async () => {});

beforeEach(() => {
  stagePaths.mockReset();
  unstagePaths.mockReset();
  useRepo.setState({ fileView: null, stagePaths, unstagePaths });
});

describe("useIncludeActions", () => {
  it("computes roll-ups, toggles rows/dirs/all, and resolves staged-only vs unstaged sources", () => {
    const changes: WorkingChanges = {
      staged: [f("src/staged.ts"), f("src/mixed.ts")],
      unstaged: [f("src/mixed.ts"), f("src/unstaged.ts")],
      conflicted: [],
      advanced: emptyAdvancedState,
    };
    const rows = includeRows(changes);
    const { result } = renderHook(() => useIncludeActions(rows, changes));

    expect(result.current.files.map((item) => item.path)).toEqual([
      "src/mixed.ts",
      "src/staged.ts",
      "src/unstaged.ts",
    ]);
    expect(result.current.sectionRollup).toBe("mixed");
    expect(result.current.sectionDisabledReason).toBeNull();
    expect(result.current.isStagedOnly("src/staged.ts")).toBe(true);
    expect(result.current.sourceFor("src/staged.ts")).toBe("staged");
    expect(result.current.isStagedOnly("src/mixed.ts")).toBe(false);
    expect(result.current.sourceFor("src/mixed.ts")).toBe("unstaged");

    act(() => result.current.toggleAll());
    expect(stagePaths).toHaveBeenLastCalledWith(["src/mixed.ts", "src/unstaged.ts"]);

    const stagedAction = result.current.rowAction(f("src/staged.ts"));
    expect(stagedAction.tone).toBe("unstage");
    expect(stagedAction.checked).toBe(true);
    act(() => stagedAction.onAction());
    expect(unstagePaths).toHaveBeenLastCalledWith(["src/staged.ts"]);

    const dirAction = result.current.dirAction(["src/mixed.ts", "src/staged.ts"]);
    expect(dirAction.checked).toBe("mixed");
    act(() => dirAction.onAction());
    expect(stagePaths).toHaveBeenLastCalledWith(["src/mixed.ts"]);
  });

  it("blocks mutations when a file is guarded on either side or a diff draft is dirty", () => {
    const sparseChanges: WorkingChanges = {
      staged: [f("docs/guarded.txt")],
      unstaged: [f("docs/guarded.txt")],
      conflicted: [],
      advanced: {
        submodules: [],
        lfs: { detected: false, installed: null, issues: [] },
        sparseCheckout: { enabled: true, patterns: ["/*", "!/*/", "/src/"], truncated: false },
      },
    };
    const sparseRows = includeRows(sparseChanges);
    const guarded = renderHook(() => useIncludeActions(sparseRows, sparseChanges));
    expect(guarded.result.current.sectionDisabledReason).toContain("Outside sparse checkout");
    expect(guarded.result.current.rowAction(f("docs/guarded.txt")).disabledReason).toContain(
      "Outside sparse checkout",
    );

    const cleanChanges: WorkingChanges = {
      staged: [],
      unstaged: [f("src/a.ts")],
      conflicted: [],
      advanced: emptyAdvancedState,
    };
    const cleanRows = includeRows(cleanChanges);
    useRepo.setState({
      fileView: {
        surface: "diff",
        path: "src/a.ts",
        loading: false,
        error: null,
        content: null,
        edit: { draft: "dirty", baseSize: 0, baseExpectedState: "s", saving: false, error: null },
      },
    });
    const dirty = renderHook(() => useIncludeActions(cleanRows, cleanChanges));
    expect(dirty.result.current.sectionDisabledReason).toBe("Unsaved changes");
    act(() => dirty.result.current.toggleAll());
    expect(stagePaths).not.toHaveBeenCalled();
    expect(unstagePaths).not.toHaveBeenCalled();
  });
});
