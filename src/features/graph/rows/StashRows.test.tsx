import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { StashRow as NavStashRow } from "@/components/navigation/branch-navigator/rows";
import { StashContextRow, StashFallbackRow, StashRow } from "./StashRows";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  computeColumnLayout,
} from "@/features/graph/columns";
import { formatDate, formatFullDate } from "./model/historyRowShared";

describe("StashRows", () => {
  it("renders StashRow, StashFallbackRow, and StashContextRow", () => {
    const onSelect = vi.fn();
    render(
      <div>
        <StashRow
          stash={{
            index: 0,
            oid: "abc1234",
            message: "WIP on main",
            timestamp: 1700000000,
            baseOid: "def5678",
            baseTimestamp: 1699999000,
            context: [],
          }}
          top={0}
          rowHeight={34}
          graphColW={80}
          nodeX={20}
          selected={false}
          focused={false}
          flash={false}
          dimmed={false}
          onSelect={onSelect}
        />
        <StashFallbackRow count={2} top={34} rowHeight={34} graphColW={80} nodeX={20} dimmed={false} />
        <StashContextRow
          commit={{
            id: "ctx1234",
            shortId: "ctx1234",
            summary: "Base commit",
            authorName: "Alex",
            authorEmail: "alex@example.com",
            timestamp: 1700000000,
            parents: [],
          }}
          top={68}
          rowHeight={34}
          graphColW={80}
          nodeX={20}
          dimmed={false}
        />
      </div>,
    );

    expect(screen.getByText("WIP on main")).toBeInTheDocument();
    expect(screen.getByText("Base commit")).toBeInTheDocument();

    fireEvent.click(screen.getByText("WIP on main"));
    expect(onSelect).toHaveBeenCalledWith("abc1234", { shift: false, additive: false });
  });

  it("hides stash graph markers and renders SHA cells when Graph is off and SHA is on", () => {
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, graph: false, sha: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      80,
    );
    render(
      <div>
        <StashRow
          stash={{
            index: 0,
            oid: "abc1234999",
            message: "WIP on main",
            timestamp: 1700000000,
            baseOid: "def5678",
            baseTimestamp: 1699999000,
            context: [],
          }}
          top={0}
          rowHeight={34}
          graphColW={0}
          columnLayout={layout}
          nodeX={20}
          selected={false}
          focused={false}
          flash={false}
          dimmed={false}
          onSelect={vi.fn()}
        />
        <StashFallbackRow
          count={2}
          top={34}
          rowHeight={34}
          graphColW={0}
          columnLayout={layout}
          nodeX={20}
          dimmed={false}
        />
      </div>,
    );

    expect(screen.queryByTestId("stash-graph-marker")).not.toBeInTheDocument();
    expect(screen.getByText("abc1234")).toBeInTheDocument();
  });

  it("keeps accessible names and shows compact badges when only Branch / Tag is visible", () => {
    const layout = computeColumnLayout(
      { branchTag: true, graph: false, message: false, author: false, date: false, sha: false },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      80,
    );
    render(
      <div>
        <StashRow
          stash={{
            index: 2,
            oid: "abc1234999",
            message: "WIP on feat",
            timestamp: 1700000000,
            baseOid: "def5678",
            baseTimestamp: 1699999000,
            context: [],
          }}
          top={0}
          rowHeight={34}
          graphColW={0}
          columnLayout={layout}
          nodeX={20}
          selected={false}
          focused={false}
          flash={false}
          dimmed={false}
          onSelect={vi.fn()}
        />
        <StashFallbackRow
          count={3}
          top={34}
          rowHeight={34}
          graphColW={0}
          columnLayout={layout}
          nodeX={20}
          dimmed={false}
        />
      </div>,
    );

    expect(screen.getByRole("button", { name: "stash@{2} WIP on feat" })).toHaveTextContent("{2}");
    expect(screen.getByRole("button", { name: /3 stash/i })).toHaveTextContent("3 stashes");
  });

  it("shows compact badges in Author cell in an Author-only layout instead of only dashes", () => {
    const layout = computeColumnLayout(
      { branchTag: false, graph: false, message: false, author: true, date: false, sha: false },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      80,
    );
    render(
      <div>
        <StashRow
          stash={{
            index: 1,
            oid: "abc1234999",
            message: "WIP on auth",
            timestamp: 1700000000,
            baseOid: "def5678",
            baseTimestamp: 1699999000,
            context: [],
          }}
          top={0}
          rowHeight={34}
          graphColW={0}
          columnLayout={layout}
          nodeX={20}
          selected={false}
          focused={false}
          flash={false}
          dimmed={false}
          onSelect={vi.fn()}
        />
        <StashFallbackRow
          count={2}
          top={34}
          rowHeight={34}
          graphColW={0}
          columnLayout={layout}
          nodeX={20}
          dimmed={false}
        />
      </div>,
    );

    expect(screen.getByRole("button", { name: "stash@{1} WIP on auth" })).toHaveTextContent("{1}");
    expect(screen.getByRole("button", { name: /2 stash/i })).toHaveTextContent("2 stashes");
  });

  it("uses a count-only badge for StashFallbackRow in a narrow SHA-only layout", () => {
    const layout = computeColumnLayout(
      { branchTag: false, graph: false, message: false, author: false, date: false, sha: true },
      { ...DEFAULT_GRAPH_COLUMN_WIDTHS, sha: 64 },
      80,
    );
    render(
      <StashFallbackRow
        count={4}
        top={0}
        rowHeight={34}
        graphColW={0}
        columnLayout={layout}
        nodeX={20}
        dimmed={false}
      />,
    );

    const btn = screen.getByRole("button", { name: /4 stash/i });
    expect(btn).toHaveTextContent(/^4$/);
  });

  it("renders year-aware date text and full timestamp tooltip on StashContextRow", () => {
    const priorYear = new Date().getFullYear() - 2;
    const oldTs = Math.floor(new Date(priorYear, 5, 22, 14, 35, 0).getTime() / 1000);
    const customLayout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, author: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      80,
    );
    const { rerender } = render(
      <StashContextRow
        commit={{
          id: "ctx1234",
          shortId: "ctx1234",
          summary: "Base commit",
          authorName: "Alice",
          authorEmail: "alice@example.com",
          timestamp: oldTs,
          parents: [],
        }}
        top={0}
        rowHeight={34}
        graphColW={80}
        columnLayout={customLayout}
        nodeX={20}
        dimmed={false}
      />,
    );

    const dateCell = screen.getByTestId("stash-context-date-cell");
    expect(dateCell).toHaveTextContent(formatDate(oldTs));
    expect(dateCell).toHaveTextContent(String(priorYear));
    expect(dateCell).toHaveAttribute("title", formatFullDate(oldTs));
    expect(dateCell).toHaveStyle({ width: `${DEFAULT_GRAPH_COLUMN_WIDTHS.date}px` });
    expect(dateCell).toHaveClass("overflow-hidden");
    expect(dateCell.querySelector("span")).toHaveClass("truncate");

    rerender(
      <StashContextRow
        commit={{
          id: "ctx1234",
          shortId: "ctx1234",
          summary: "Base commit",
          authorName: "Alice",
          authorEmail: "alice@example.com",
          timestamp: Number.NaN,
          parents: [],
        }}
        top={0}
        rowHeight={34}
        graphColW={80}
        nodeX={20}
        dimmed={false}
      />,
    );
    expect(screen.getByTestId("stash-context-date-cell")).not.toHaveAttribute("title");

    rerender(
      <StashContextRow
        commit={{
          id: "ctx1234",
          shortId: "ctx1234",
          summary: "Base commit",
          authorName: "Alice",
          authorEmail: "alice@example.com",
          timestamp: oldTs,
          parents: [],
        }}
        top={0}
        rowHeight={34}
        graphColW={80}
        columnLayout={customLayout}
        dateShowTime
        nodeX={20}
        dimmed={false}
      />,
    );
    expect(screen.getByTestId("stash-context-date-cell")).toHaveTextContent(
      formatDate(oldTs, { showTime: true }),
    );
  });

  it("opens inline rename from the hover/focus pencil and saves via renameStash without selecting the row", async () => {
    const realRenameStash = useRepo.getState().renameStash;
    const renameStash = vi.fn().mockResolvedValue("Renamed stash");
    const onSelect = vi.fn();
    useUi.setState({ renamingStash: null });
    useRepo.setState({ renameStash });

    try {
      render(
        <StashRow
          stash={{
            index: 0,
            oid: "abc1234",
            message: "WIP on main: 1a2b3c4 Fix header",
            timestamp: 1700000000,
            baseOid: "def5678",
            baseTimestamp: 1699999000,
            context: [],
          }}
          top={0}
          rowHeight={34}
          graphColW={80}
          nodeX={20}
          selected={false}
          focused={false}
          flash={false}
          dimmed={false}
          onSelect={onSelect}
        />,
      );

      const pencil = screen.getByRole("button", { name: "Rename stash" });
      expect(pencil.className).toContain("group-hover:opacity-100");
      expect(pencil.className).toContain("group-focus-within:opacity-100");

      fireEvent.click(pencil);
      expect(onSelect).not.toHaveBeenCalled();
      expect(useUi.getState().renamingStash).toEqual({ oid: "abc1234", surface: "graph" });

      const input = screen.getByRole("textbox", { name: "Rename stash" }) as HTMLInputElement;
      expect(input.value).toBe("1a2b3c4 Fix header");
      expect(screen.getByText("On main:")).toBeInTheDocument();

      fireEvent.change(input, { target: { value: "login refactor" } });
      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });

      expect(renameStash).toHaveBeenCalledWith("abc1234", "login refactor");
      expect(useUi.getState().renamingStash).toBeNull();
      expect(onSelect).not.toHaveBeenCalled();
    } finally {
      useRepo.setState({ renameStash: realRenameStash });
      useUi.setState({ renamingStash: null });
    }
  });

  it("mounts only one rename editor when graph and navigator rows show the same stash", () => {
    const stash = {
      index: 0,
      oid: "shared123",
      message: "WIP on main: shared stash",
      timestamp: 1700000000,
      baseOid: "def5678",
      baseTimestamp: 1699999000,
      context: [],
    };
    useUi.setState({ renamingStash: null });

    try {
      render(
        <div>
          <StashRow
            stash={stash}
            top={0}
            rowHeight={34}
            graphColW={80}
            nodeX={20}
            selected={false}
            focused={false}
            flash={false}
            dimmed={false}
            onSelect={vi.fn()}
          />
          <NavStashRow stash={stash} />
        </div>,
      );

      const [graphPencil] = screen.getAllByRole("button", { name: "Rename stash" });
      fireEvent.click(graphPencil!);

      expect(useUi.getState().renamingStash).toEqual({ oid: "shared123", surface: "graph" });
      const inputs = screen.getAllByRole("textbox", { name: "Rename stash" });
      expect(inputs).toHaveLength(1);
      expect(document.activeElement).toBe(inputs[0]);
    } finally {
      useUi.setState({ renamingStash: null });
    }
  });

  it("still mounts the inline rename editor in the graph row when the Message column is hidden", async () => {
    const realRenameStash = useRepo.getState().renameStash;
    const renameStash = vi.fn().mockResolvedValue("Renamed stash");
    const layout = computeColumnLayout(
      { branchTag: true, graph: true, message: false, author: false, date: false, sha: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      80,
    );
    useRepo.setState({ renameStash });
    useUi.setState({ renamingStash: { oid: "hidden123", surface: "graph" } });

    try {
      render(
        <StashRow
          stash={{
            index: 0,
            oid: "hidden123",
            message: "WIP on main: hidden col",
            timestamp: 1700000000,
            baseOid: "def5678",
            baseTimestamp: 1699999000,
            context: [],
          }}
          top={0}
          rowHeight={34}
          graphColW={80}
          columnLayout={layout}
          nodeX={20}
          selected={false}
          focused={false}
          flash={false}
          dimmed={false}
          onSelect={vi.fn()}
        />,
      );

      const input = screen.getByRole("textbox", { name: "Rename stash" }) as HTMLInputElement;
      expect(document.activeElement).toBe(input);
      fireEvent.change(input, { target: { value: "renamed in compact layout" } });
      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });

      expect(renameStash).toHaveBeenCalledWith("hidden123", "renamed in compact layout");
      expect(useUi.getState().renamingStash).toBeNull();
    } finally {
      useRepo.setState({ renameStash: realRenameStash });
      useUi.setState({ renamingStash: null });
    }
  });

  it("selects a focused stash row with Enter and NumpadEnter while leaving Alt+Enter to bubble", () => {
    const onSelect = vi.fn();
    render(
      <StashRow
        stash={{
          index: 0,
          oid: "stash99",
          message: "WIP on main",
          timestamp: 1700000000,
          baseOid: "def5678",
          baseTimestamp: 1699999000,
          context: [],
        }}
        top={0}
        rowHeight={34}
        graphColW={80}
        nodeX={20}
        selected={false}
        focused={true}
        flash={false}
        dimmed={false}
        onSelect={onSelect}
      />,
    );

    const row = screen.getByRole("button", { name: "stash@{0} WIP on main" });
    fireEvent.keyDown(row, { code: "NumpadEnter", key: "Enter" });
    expect(onSelect).toHaveBeenLastCalledWith("stash99", { shift: false, additive: false });

    onSelect.mockClear();
    expect(fireEvent.keyDown(row, { code: "Enter", key: "Enter", altKey: true })).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
