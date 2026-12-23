import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileChange, WorkingChanges } from "@/lib/api";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { FileListView } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { includeRows } from "@/features/changes/working-inspector/model/includeList";
import { TrackedFileSection } from "./TrackedFileSection";

const f = (path: string, status: FileChange["status"] = "M"): FileChange => ({
  path,
  status,
  add: 1,
  del: 0,
  binary: false,
});

const emptyChanges = (overrides: Partial<WorkingChanges>): WorkingChanges => ({
  staged: [],
  unstaged: [],
  conflicted: [],
  advanced: emptyAdvancedState,
  ...overrides,
});

const stagePaths = vi.fn(async () => {});
const unstagePaths = vi.fn(async () => {});

beforeEach(() => {
  stagePaths.mockReset();
  unstagePaths.mockReset();
  useRepo.setState({ fileView: null, stagePaths, unstagePaths });
});

function renderTracked(overrides: Partial<Parameters<typeof TrackedFileSection>[0]> = {}) {
  const changes =
    overrides.changes ??
    emptyChanges({
      staged: [f("src/staged.ts"), f("src/mixed.ts")],
      unstaged: [f("src/mixed.ts"), f("src/unstaged.ts")],
    });
  const rows = overrides.rows ?? includeRows(changes);
  const props: Parameters<typeof TrackedFileSection>[0] = {
    title: "Tracked",
    rows,
    totalCount: overrides.totalCount ?? rows.length,
    changes,
    view: FileListView.Path,
    collapsed: false,
    onToggleCollapsed: vi.fn(),
    selectedPath: null,
    cursorPath: null,
    menuPath: null,
    onSelect: vi.fn(),
    onContextMenu: vi.fn(),
    onDirContextMenu: vi.fn(),
    ...overrides,
  };
  return { ...render(<TrackedFileSection {...props} />), props };
}

describe("TrackedFileSection", () => {
  it("supports collapse toggle independently of section roll-up checkbox and hides roll-up when filtered", async () => {
    const user = userEvent.setup();
    const { props, rerender } = renderTracked({ collapsed: true });

    expect(screen.queryByText("mixed.ts")).not.toBeInTheDocument();
    const sectionBox = screen.getByRole("checkbox", { name: "Include all" });
    expect(sectionBox).toHaveAttribute("aria-checked", "mixed");
    await user.click(sectionBox);
    expect(stagePaths).toHaveBeenCalledWith(["src/mixed.ts", "src/unstaged.ts"]);
    expect(props.onToggleCollapsed).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Expand Tracked (3)" }));
    expect(props.onToggleCollapsed).toHaveBeenCalledTimes(1);

    // Filtered bucket shows matching / total and hides section roll-up; forceExpanded disables toggle.
    const filteredRows = props.rows.filter((r) => r.path === "src/staged.ts");
    rerender(
      <TrackedFileSection
        {...props}
        rows={filteredRows}
        totalCount={3}
        collapsed={true}
        forceExpanded={true}
      />,
    );
    expect(screen.queryByRole("checkbox", { name: /Include all|Exclude all/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tracked (1 / 3)" })).toBeDisabled();
    expect(screen.getByText("staged.ts")).toBeInTheDocument();
  });

  it("distinguishes no-filter-match from empty section", () => {
    const { rerender, props } = renderTracked({ rows: [], totalCount: 2 });
    expect(screen.getByText("No files match the filter.")).toBeInTheDocument();

    rerender(<TrackedFileSection {...props} rows={[]} totalCount={0} />);
    expect(screen.getByText("No files.")).toBeInTheDocument();
  });

  it("advances keyboard cursor through filtered rows in display order while activePath is hidden", async () => {
    const user = userEvent.setup();
    const changes = emptyChanges({
      unstaged: [f("a.ts"), f("b.ts"), f("c.ts")],
    });
    const rows = includeRows(changes);
    const onSelect = vi.fn();
    const { rerender } = renderTracked({
      changes,
      rows,
      selectedPath: null,
      cursorPath: "a.ts",
      onSelect,
    });

    const list = screen.getByRole("list");
    list.focus();
    await user.keyboard("{ArrowDown}");
    expect(onSelect).toHaveBeenLastCalledWith("b.ts", "unstaged");

    rerender(
      <TrackedFileSection
        title="Tracked"
        rows={rows}
        totalCount={rows.length}
        changes={changes}
        view={FileListView.Path}
        collapsed={false}
        onToggleCollapsed={vi.fn()}
        selectedPath={null}
        cursorPath="b.ts"
        menuPath={null}
        onSelect={onSelect}
        onContextMenu={vi.fn()}
        onDirContextMenu={vi.fn()}
      />,
    );
    list.focus();
    await user.keyboard("{ArrowDown}");
    expect(onSelect).toHaveBeenLastCalledWith("c.ts", "unstaged");
  });

  it("highlights menu target by path and passes source-specific selection and discard flags", () => {
    const { props } = renderTracked({ menuPath: "src/mixed.ts" });

    const mixedRow = screen.getByText("mixed.ts").closest("button")!;
    expect(mixedRow.className).toMatch(/ring-1\b/);

    fireEvent.click(screen.getByText("staged.ts"));
    expect(props.onSelect).toHaveBeenCalledWith("src/staged.ts", "staged");
    fireEvent.contextMenu(screen.getByText("staged.ts"));
    expect(props.onContextMenu).toHaveBeenCalledWith("src/staged.ts", true, expect.anything());

    fireEvent.click(screen.getByText("mixed.ts"));
    expect(props.onSelect).toHaveBeenCalledWith("src/mixed.ts", "unstaged");
    fireEvent.contextMenu(screen.getByText("mixed.ts"));
    expect(props.onContextMenu).toHaveBeenCalledWith("src/mixed.ts", false, expect.anything());
  });

  it("keeps directory actions scoped to this section and forwards directory context menus", async () => {
    const user = userEvent.setup();
    const changes = emptyChanges({
      staged: [f("src/tracked.ts")],
      unstaged: [f("src/tracked.ts"), f("src/new.txt", "U")],
    });
    const allRows = includeRows(changes);
    const trackedRows = allRows.filter((r) => r.path === "src/tracked.ts");
    const { props } = renderTracked({
      changes,
      rows: trackedRows,
      totalCount: 1,
      view: FileListView.Tree,
    });

    const dirLabel = screen.getByText("src");
    fireEvent.contextMenu(dirLabel);
    expect(props.onDirContextMenu).toHaveBeenCalledWith("src", expect.anything());

    const dirHeader = dirLabel.closest(".group") as HTMLElement;
    await user.click(within(dirHeader).getByRole("checkbox"));
    expect(stagePaths).toHaveBeenCalledWith(["src/tracked.ts"]);
  });

  it("disables checkboxes when a path is guarded on either side or a diff draft is dirty", () => {
    const sparseChanges = emptyChanges({
      staged: [f("docs/guarded.txt")],
      unstaged: [f("docs/guarded.txt")],
      advanced: {
        submodules: [],
        lfs: { detected: false, installed: null, issues: [] },
        sparseCheckout: { enabled: true, patterns: ["/*", "!/*/", "/src/"], truncated: false },
      },
    });
    const { rerender, props } = renderTracked({
      changes: sparseChanges,
      rows: includeRows(sparseChanges),
      view: FileListView.Tree,
    });
    for (const checkbox of screen.getAllByRole("checkbox")) {
      expect(checkbox).toBeDisabled();
    }

    const cleanChanges = emptyChanges({ unstaged: [f("src/a.ts")] });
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
    rerender(
      <TrackedFileSection
        {...props}
        changes={cleanChanges}
        rows={includeRows(cleanChanges)}
        totalCount={1}
        view={FileListView.Path}
      />,
    );
    for (const checkbox of screen.getAllByRole("checkbox")) {
      expect(checkbox).toBeDisabled();
    }
  });
});
