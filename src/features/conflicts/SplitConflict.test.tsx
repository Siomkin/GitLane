// The split editor's lifetime contract (GL-179): on mount it lands on the first
// still-unresolved conflict (counter + reveal); while the same file stays
// mounted, an external refresh that re-derives the rows must not move the
// user's active conflict. The workspace remounts the editor per file (key=path).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SplitConflict } from "./SplitConflict";
import { buildLineEditor, parseConflict, type LineSelection } from "./conflictModel";

const scrollSpy = vi.fn();
Object.defineProperty(Element.prototype, "scrollIntoView", { value: scrollSpy, writable: true });
vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
  cb(0);
  return 0;
});
vi.stubGlobal("cancelAnimationFrame", () => {});

const TWO_CONFLICTS = [
  "a",
  "<<<<<<< HEAD",
  "one-ours",
  "=======",
  "one-theirs",
  ">>>>>>> b",
  "mid",
  "<<<<<<< HEAD",
  "two-ours",
  "=======",
  "two-theirs",
  ">>>>>>> b",
  "end",
  "",
].join("\n");

const ONE_CONFLICT = [
  "a",
  "<<<<<<< HEAD",
  "one-ours",
  "=======",
  "one-theirs",
  ">>>>>>> b",
  "end",
  "",
].join("\n");

const regions = parseConflict(TWO_CONFLICTS);
const oneRegion = parseConflict(ONE_CONFLICT);

/** selectionFor with the first conflict (region 1) fully picked = resolved. */
const firstResolved = (idx: number): LineSelection =>
  idx === 1 ? new Set(["a:0"]) : new Set<string>();

function editorForRegions(
  rs: ReturnType<typeof parseConflict>,
  selectionFor: (idx: number) => LineSelection,
) {
  return (
    <SplitConflict
      editor={buildLineEditor(rs, selectionFor)}
      oursSub="main (ours)"
      theirsSub="incoming (theirs)"
      onToggleLine={vi.fn()}
      onSetBlock={vi.fn()}
      onTakeBlock={vi.fn()}
      onSelectAll={vi.fn()}
      onUndo={vi.fn()}
      onEditOutput={vi.fn()}
    />
  );
}

const editorFor = (selectionFor: (idx: number) => LineSelection) =>
  editorForRegions(regions, selectionFor);

beforeEach(() => {
  scrollSpy.mockClear();
});

describe("SplitConflict — landing lifetime (GL-179)", () => {
  it("lands on the first still-unresolved conflict on mount", () => {
    render(editorFor(firstResolved));
    // Region 1 is resolved → the landing target is the second hunk (region 3),
    // revealed in every pane that shows it.
    expect(screen.getByText(/conflict 2 of 2/)).toBeInTheDocument();
    const targets = scrollSpy.mock.contexts.map((el) => (el as Element).getAttribute("data-region"));
    expect(targets.length).toBeGreaterThan(0);
    expect(new Set(targets)).toEqual(new Set(["3"]));
  });

  it("keeps the active conflict when rows re-derive while mounted", () => {
    const { rerender } = render(editorFor(firstResolved));
    expect(screen.getByText(/conflict 2 of 2/)).toBeInTheDocument();
    const scrollsAfterMount = scrollSpy.mock.calls.length;

    // External refresh: the first hunk's picks were cleared (both unresolved
    // again). The landing must not re-run — the user stays on conflict 2.
    rerender(editorFor(() => new Set<string>()));
    expect(screen.getByText(/conflict 2 of 2/)).toBeInTheDocument();
    expect(scrollSpy.mock.calls.length).toBe(scrollsAfterMount);
  });

  it("restores the position when the count grows back to include it", () => {
    const { rerender } = render(editorFor(firstResolved));
    expect(screen.getByText(/conflict 2 of 2/)).toBeInTheDocument();

    // Count dips to one (clamped to conflict 1 of 1)...
    rerender(editorForRegions(oneRegion, () => new Set<string>()));
    expect(screen.getByText(/conflict 1 of 1/)).toBeInTheDocument();

    // ...then a hunk re-conflicts and the count returns. The raw index was
    // preserved, so the user lands back on conflict 2 rather than being pinned
    // to the shrunken max.
    rerender(editorFor(() => new Set<string>()));
    expect(screen.getByText(/conflict 2 of 2/)).toBeInTheDocument();
  });

  it("clamps the nav guards, not just the counter, when the count shrinks", () => {
    const { rerender } = render(editorFor(firstResolved));
    // On conflict 2 of 2, Previous is enabled and Next is at the end (disabled).
    expect(screen.getByRole("button", { name: "Previous conflict" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Next conflict" })).toBeDisabled();

    // Shrink to one hunk: the active index clamps to 0, so both guards must
    // reflect a single-hunk view (Previous disabled at the start, Next disabled
    // at the end) — never a stale "can go previous" from the raw index.
    rerender(editorForRegions(oneRegion, () => new Set<string>()));
    expect(screen.getByText(/conflict 1 of 1/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous conflict" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next conflict" })).toBeDisabled();
  });

  it("hides the nav when the file drops to zero conflicts without throwing", () => {
    const { rerender } = render(editorFor(firstResolved));
    expect(screen.getByText(/conflict 2 of 2/)).toBeInTheDocument();

    // Every hunk resolved away (total → 0): the counter/nav block is gated on
    // `total > 0`, so it disappears and nothing reads a negative index.
    rerender(editorForRegions([], () => new Set<string>()));
    expect(screen.queryByText(/conflict \d+ of/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next conflict" })).not.toBeInTheDocument();
  });

  it("re-lands when remounted for another file", () => {
    render(editorFor(firstResolved));
    expect(screen.getByText(/conflict 2 of 2/)).toBeInTheDocument();

    cleanup();
    render(editorFor(() => new Set<string>()));
    // Fresh mount, nothing resolved → lands on the first conflict.
    expect(screen.getByText(/conflict 1 of 2/)).toBeInTheDocument();
  });
});

describe("SplitConflict — editable output", () => {
  it("types a resolution into an open hunk", () => {
    const onEditOutput = vi.fn();
    render(
      <SplitConflict
        editor={buildLineEditor(oneRegion, () => new Set())}
        oursSub="main (ours)"
        theirsSub="incoming (theirs)"
        onToggleLine={vi.fn()}
        onSetBlock={vi.fn()}
        onTakeBlock={vi.fn()}
        onSelectAll={vi.fn()}
        onUndo={vi.fn()}
        onEditOutput={onEditOutput}
      />,
    );

    fireEvent.change(screen.getByLabelText("Conflict 1 resolution"), { target: { value: "merged" } });
    expect(onEditOutput).toHaveBeenCalledWith(1, ["merged"]);
    expect(screen.getByLabelText("Conflict 1 resolution")).toHaveAttribute("wrap", "off");
  });

  it("lets a filled hunk be rewritten", () => {
    const onEditOutput = vi.fn();
    render(
      <SplitConflict
        editor={buildLineEditor(oneRegion, (idx) => (idx === 1 ? new Set(["a:0"]) : new Set()))}
        oursSub="main (ours)"
        theirsSub="incoming (theirs)"
        onToggleLine={vi.fn()}
        onSetBlock={vi.fn()}
        onTakeBlock={vi.fn()}
        onSelectAll={vi.fn()}
        onUndo={vi.fn()}
        onEditOutput={onEditOutput}
      />,
    );

    const field = screen.getByLabelText("Conflict 1 resolution");
    expect(field).toHaveValue("one-ours");
    fireEvent.change(field, { target: { value: "fixed" } });
    expect(onEditOutput).toHaveBeenCalledWith(1, ["fixed"]);
  });

  it("numbers and highlights filled output the same way as the A/B panes", () => {
    render(
      <SplitConflict
        editor={buildLineEditor(oneRegion, () => new Set(), (idx) =>
          idx === 1 ? ["const x = 1"] : undefined,
        )}
        oursSub="main (ours)"
        theirsSub="incoming (theirs)"
        onToggleLine={vi.fn()}
        onSetBlock={vi.fn()}
        onTakeBlock={vi.fn()}
        onSelectAll={vi.fn()}
        onUndo={vi.fn()}
        onEditOutput={vi.fn()}
      />,
    );

    expect(screen.getByText("const").className).toMatch(/c678dd/);
    expect(screen.getByLabelText("Conflict 1 resolution")).toHaveClass("text-transparent");
    // Hunk lines continue the Output file sequence (`a` is 1, this line is 2).
    expect(document.querySelector("[data-start-no]")).toHaveAttribute("data-start-no", "2");
  });
});

describe("SplitConflict — long files", () => {
  it("mounts only nearby lines, and keeps far conflicts reachable by the nav", () => {
    const context = Array.from({ length: 5000 }, (_, i) => `ctx-${i + 1}`);
    const far = parseConflict([...context, ONE_CONFLICT].join("\n"));
    const { container } = render(editorForRegions(far, () => new Set()));
    expect(container.querySelectorAll("[data-index]").length).toBeLessThan(500);
    // Both panes and the output: each has its own scroll target.
    expect(container.querySelectorAll('[data-region="1"]')).toHaveLength(3);
    expect(scrollSpy).toHaveBeenCalledTimes(3);
  });
});

it("sizes the line number columns for the longest number in a 10,000+ line file", () => {
  const text = `${"x\n".repeat(12_000)}${ONE_CONFLICT}`;
  const { container } = render(editorForRegions(parseConflict(text), () => new Set<string>()));
  const panes = [...container.querySelectorAll<HTMLElement>(".overflow-auto.py-1")];
  expect(panes.map((pane) => pane.style.getPropertyValue("--line-no"))).toEqual(["5ch", "5ch", "5ch"]);
});
