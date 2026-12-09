import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { StashContextRow, StashFallbackRow, StashRow } from "./StashRows";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  computeColumnLayout,
} from "./columns";
import { formatDate, formatFullDate } from "./historyRowShared";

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

    expect(screen.getByRole("button", { name: "stash@{2} WIP on feat" })).toHaveTextContent("stash@{2}");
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

    expect(screen.getByRole("button", { name: "stash@{1} WIP on auth" })).toHaveTextContent("stash@{1}");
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
  });
});
