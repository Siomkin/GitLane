import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { StashContextRow, StashFallbackRow, StashRow } from "./StashRows";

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
});
