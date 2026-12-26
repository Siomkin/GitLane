import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { ConflictEditor } from "./ConflictEditor";
import type { FileResolutionState } from "./conflict-workspace/conflictWorkspaceModel";
import { buildLineEditor } from "./conflictModel";
import { layoutFile } from "./three-way/layout";

type Props = ComponentProps<typeof ConflictEditor>;

// A full prop set for the (otherwise pure) editor; override per test.
const file = { path: "src/a.ts", kind: "text", deletedSide: "", resolved: false } as const;
const state = (over: Partial<FileResolutionState> = {}): FileResolutionState => ({
  totalHunks: 1,
  decided: 0,
  pending: 0,
  malformed: false,
  noMarkers: false,
  binary: false,
  wholeFile: false,
  staged: false,
  resolved: false,
  ...over,
});
const props = (over: Partial<Props> = {}): Props => ({
  file,
  files: [file],
  regions: [],
  state: state(),
  tooLarge: false,
  content: "",
  loading: false,
  mode: "inline",
  onMode: vi.fn(),
  threeWay: {
    layout: layoutFile({ regions: [], blocks: [] }, {}, {}),
    actions: { onDecide: vi.fn(), onApply: vi.fn(), onIgnore: vi.fn(), onUndo: vi.fn(), onEdit: vi.fn() },
    noAncestor: false,
    auto: { available: 0, resolved: 0 },
    onAutoResolve: vi.fn(),
    onUndoAuto: vi.fn(),
    onApplyPending: vi.fn(),
    onTakeAll: vi.fn(),
  },
  split: {
    editor: buildLineEditor([], () => new Set()),
    onToggleLine: vi.fn(),
    onSetBlock: vi.fn(),
    onTakeBlock: vi.fn(),
    onSelectAll: vi.fn(),
    onEditOutput: vi.fn(),
  },
  choiceFor: () => undefined,
  oursSub: "current (ours)",
  theirsSub: "incoming (theirs)",
  listCollapsed: false,
  onToggleList: vi.fn(),
  onSelectFile: vi.fn(),
  autoNext: true,
  hasNext: false,
  onToggleAutoNext: vi.fn(),
  onDecide: vi.fn(),
  onUndo: vi.fn(),
  onMarkResolved: vi.fn(),
  onUnstage: vi.fn(),
  onAcceptSide: vi.fn(),
  ...over,
});
const wholeFile = { state: state({ wholeFile: true, binary: true }), content: null };

describe("ConflictEditor", () => {
  it("falls back to the whole-file picker when a text file's content is binary", () => {
    // Regression guard: a file libgit2 calls "text" can return binary content
    // (non-UTF-8); without the fallback the user gets an empty line editor.
    const onAcceptSide = vi.fn();
    render(<ConflictEditor {...props({ ...wholeFile, onAcceptSide })} />);

    // The line-editor resolve footer is gone...
    expect(screen.queryByText(/Mark resolved/i)).not.toBeInTheDocument();
    // ...and the whole-file side picker is shown, wired to ours/theirs.
    fireEvent.click(screen.getByText("Keep current (ours)"));
    expect(onAcceptSide).toHaveBeenCalledWith("ours");
    fireEvent.click(screen.getByText("Take incoming (theirs)"));
    expect(onAcceptSide).toHaveBeenCalledWith("theirs");
  });

  it("says an over-cap text file is too large, not binary", () => {
    render(<ConflictEditor {...props({ ...wholeFile, tooLarge: true })} />);
    expect(screen.getByText("Too large to merge line by line")).toBeInTheDocument();
    expect(screen.queryByText(/Binary file/)).not.toBeInTheDocument();
    expect(screen.getByText("Keep current (ours)")).toBeInTheDocument();
  });

  it("shows the line editor for normal (non-binary) text content", () => {
    render(<ConflictEditor {...props()} />);
    expect(screen.getByText(/Mark resolved/i)).toBeInTheDocument();
    expect(screen.queryByText("Keep current (ours)")).not.toBeInTheDocument();
  });

  it("warns and keeps the stage button disabled for malformed markers", () => {
    render(<ConflictEditor {...props({ state: state({ malformed: true }) })} />);
    expect(screen.getByText(/markers look malformed/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Mark resolved/i })).toBeDisabled();
  });

  it("lets a binary conflict stage an external resolution", () => {
    const onMarkResolved = vi.fn();
    render(
      <ConflictEditor
        {...props({
          file: { path: "img.png", kind: "binary", deletedSide: "", resolved: false },
          ...wholeFile,
          onMarkResolved,
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Stage current version/i }));
    expect(onMarkResolved).toHaveBeenCalled();
  });

  it("offers Stage current version for a modify/delete conflict", () => {
    render(
      <ConflictEditor
        {...props({ file: { path: "a.ts", kind: "deleted", deletedSide: "ours", resolved: false }, ...wholeFile })}
      />,
    );
    expect(screen.getByRole("button", { name: /Stage current version/i })).toBeInTheDocument();
  });

  it("shows a single Accept-deletion card for a both-deleted (DD) conflict", () => {
    const onAcceptSide = vi.fn();
    render(
      <ConflictEditor
        {...props({
          file: { path: "orig.ts", kind: "deleted", deletedSide: "both", resolved: false },
          ...wholeFile,
          onAcceptSide,
        })}
      />,
    );
    // Neither side has a version to keep — no "Keep …" choice, no side blame.
    expect(screen.getByText(/Deleted on both/)).toBeInTheDocument();
    expect(screen.queryByText(/Keep current \(ours\)/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Keep incoming \(theirs\)/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Accept deletion"));
    expect(onAcceptSide).toHaveBeenCalledWith("ours");
  });

  it("offers Unstage for a staged whole-file conflict", () => {
    const onUnstage = vi.fn();
    render(
      <ConflictEditor
        {...props({
          file: { path: "img.png", kind: "binary", deletedSide: "", resolved: true },
          state: state({ wholeFile: true, staged: true, resolved: true }),
          onUnstage,
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Unstage/i }));
    expect(onUnstage).toHaveBeenCalled();
  });

  it("shows the staged result instead of an empty pane", () => {
    render(<ConflictEditor {...props({ state: state({ staged: true, resolved: true }), content: "merged line\n" })} />);

    // Highlighting splits the line across token spans — match the pieces.
    expect(screen.getByText("merged")).toBeInTheDocument();
    expect(screen.getByText("line")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unstage" })).toBeInTheDocument();
    expect(screen.queryByText(/Unstage it below/)).not.toBeInTheDocument();
  });

  it("syntax-highlights the staged result the same way as the conflict editor", () => {
    render(
      <ConflictEditor
        {...props({
          state: state({ staged: true, resolved: true }),
          content: 'import json\nTIMEOUT = 20\n',
        })}
      />,
    );

    expect(screen.getByText("import").className).toMatch(/c678dd/);
    expect(screen.getByText("20").className).toMatch(/d19a66/);
  });

  it("switches files from the toolbar while the list is hidden", () => {
    const onSelectFile = vi.fn();
    const other = { ...file, path: "src/b.ts" };
    render(<ConflictEditor {...props({ files: [file, other], listCollapsed: true, onSelectFile })} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Conflicted file" }), { target: { value: "src/b.ts" } });
    expect(onSelectFile).toHaveBeenCalledWith("src/b.ts");
    expect(screen.getByText("2 left")).toBeInTheDocument();
  });

  it("names the next step on the stage button", () => {
    const resolved = { state: state({ decided: 1, resolved: true }), hasNext: true };
    const { rerender } = render(<ConflictEditor {...props(resolved)} />);
    expect(screen.getByRole("button", { name: "Mark resolved & next" })).toBeEnabled();
    rerender(<ConflictEditor {...props({ ...resolved, autoNext: false })} />);
    expect(screen.getByRole("button", { name: "Mark resolved & stage" })).toBeEnabled();
  });

  it("edits an agent's whole-file rewrite in Side by side through the shared actions", () => {
    const base = props();
    const layout = layoutFile({ regions: [], blocks: [] }, {}, {}, "one\r\ntwo\r\n");
    render(<ConflictEditor {...base} mode="split" threeWay={{ ...base.threeWay, layout }} />);
    const output = screen.getByLabelText("Merged file resolution");
    expect(output).toHaveValue("one\ntwo");
    fireEvent.change(output, { target: { value: "one\n2" } });
    expect(base.threeWay.actions.onEdit).toHaveBeenCalledWith(layout.items[0], ["one", "2"]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(base.threeWay.actions.onUndo).toHaveBeenCalledWith(layout.items[0]);
  });
});
