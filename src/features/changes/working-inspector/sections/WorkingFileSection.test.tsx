import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { FileChange, WorkingChanges } from "@/lib/api";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { FileListView } from "@/lib/ui";
import { FileSection } from "./WorkingFileSection";

const file = (path: string, over: Partial<FileChange> = {}): FileChange => ({
  path,
  status: "M",
  add: 1,
  del: 0,
  binary: false,
  ...over,
});

function renderSection(overrides: Partial<Parameters<typeof FileSection>[0]> = {}) {
  const files = overrides.files ?? [file("src/a.ts")];
  const props: Parameters<typeof FileSection>[0] = {
    title: "Unstaged",
    files,
    totalCount: overrides.totalCount ?? files.length,
    view: FileListView.Path,
    selectedPath: null,
    tone: "stage",
    allLabel: "Stage all",
    onAll: vi.fn(),
    changes: { staged: [], unstaged: files, conflicted: [], advanced: emptyAdvancedState },
    onAction: vi.fn(),
    onDirAction: vi.fn(),
    onSelect: vi.fn(),
    onContextMenu: vi.fn(),
    onDirContextMenu: vi.fn(),
    menuPath: null,
    onToggleCollapsed: vi.fn(),
    ...overrides,
  };
  return { ...render(<FileSection {...props} />), props };
}

describe("FileSection", () => {
  it("renders expanded by default with an accessible collapse toggle", async () => {
    const user = userEvent.setup();
    const { props } = renderSection();

    const toggle = screen.getByRole("button", { name: "Collapse Unstaged (1)" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle.className).toContain("focus-visible:ring-2");
    expect(screen.getByText("a.ts")).toBeInTheDocument();

    await user.click(toggle);
    expect(props.onToggleCollapsed).toHaveBeenCalledTimes(1);
  });

  it("hides the file list when collapsed while keeping count and bulk action clickable", async () => {
    const user = userEvent.setup();
    const { props } = renderSection({ collapsed: true });

    const toggle = screen.getByRole("button", { name: "Expand Unstaged (1)" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("a.ts")).not.toBeInTheDocument();

    const bulkBtn = screen.getByRole("button", { name: "Stage all" });
    await user.click(bulkBtn);
    expect(props.onAll).toHaveBeenCalledTimes(1);
    expect(props.onToggleCollapsed).not.toHaveBeenCalled();
  });

  it("auto-expands and disables the collapse toggle when forceExpanded is true", () => {
    renderSection({ collapsed: true, forceExpanded: true });

    const toggle = screen.getByRole("button", { name: "Unstaged (1)" });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("a.ts")).toBeInTheDocument();
  });

  it("distinguishes no-filter-match from empty section", () => {
    const { rerender } = renderSection({ files: [], totalCount: 2 });
    expect(screen.getByText("No files match the filter.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stage all" })).not.toBeInTheDocument();

    rerender(
      <FileSection
        title="Unstaged"
        files={[]}
        totalCount={0}
        view={FileListView.Path}
        selectedPath={null}
        tone="stage"
        allLabel="Stage all"
        onAll={vi.fn()}
        changes={{ staged: [], unstaged: [], conflicted: [], advanced: emptyAdvancedState }}
        onAction={vi.fn()}
        onDirAction={vi.fn()}
        onSelect={vi.fn()}
        onContextMenu={vi.fn()}
        onDirContextMenu={vi.fn()}
        menuPath={null}
      />,
    );
    expect(screen.getByText("No files.")).toBeInTheDocument();
  });
});

describe("FileSection folder guard", () => {
  it("blocks only the folder holding a guarded file", () => {
    const files = [
      file("lib/sub", { advanced: { kind: "submodule", message: "Submodule lib/sub" } }),
      file("lib/other.ts"),
      file("src/a.ts"),
      file("src/b.ts"),
    ];
    const changes: WorkingChanges = {
      staged: [],
      unstaged: files,
      conflicted: [],
      advanced: emptyAdvancedState,
    };
    const onDirAction = vi.fn();
    render(
      <FileSection
        title="Unstaged"
        files={files}
        totalCount={files.length}
        view={FileListView.Tree}
        selectedPath={null}
        tone="stage"
        allLabel="Stage all"
        onAll={() => {}}
        changes={changes}
        onAction={() => {}}
        onDirAction={onDirAction}
        onSelect={() => {}}
        onContextMenu={() => {}}
        onDirContextMenu={() => {}}
        menuPath={null}
      />,
    );
    const lib = screen.getByText("lib").closest(".group")!.querySelector("button[aria-label='Stage']")!;
    const src = screen.getByText("src").closest(".group")!.querySelector("button[aria-label='Stage']")!;
    expect(lib).toBeDisabled();
    expect(lib.getAttribute("title")).toContain("Submodule lib/sub");
    expect(src).toBeEnabled();
  });
});
