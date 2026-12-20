import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  FileListSort,
  FileListView,
  StagingGroupBy,
  StagingOrder,
  TrackedOrder,
} from "@/lib/ui";
import { WorkingDisplayPopover } from "./WorkingDisplayPopover";

function renderPopover(overrides: Partial<Parameters<typeof WorkingDisplayPopover>[0]> = {}) {
  const props: Parameters<typeof WorkingDisplayPopover>[0] = {
    view: FileListView.Path,
    sort: FileListSort.Path,
    groupBy: StagingGroupBy.StagedUnstaged,
    stagingOrder: StagingOrder.UnstagedFirst,
    trackedOrder: TrackedOrder.TrackedFirst,
    showGrouping: true,
    onViewChange: vi.fn(),
    onSortChange: vi.fn(),
    onGroupByChange: vi.fn(),
    onStagingOrderChange: vi.fn(),
    onTrackedOrderChange: vi.fn(),
    ...overrides,
  };
  return { ...render(<WorkingDisplayPopover {...props} />), props };
}

describe("WorkingDisplayPopover", () => {
  it("opens via keyboard, exposes localized groups with aria-pressed and focus rings, and fires callbacks", async () => {
    const user = userEvent.setup();
    const { props } = renderPopover();

    const trigger = screen.getByRole("button", { name: "Display options: List" });
    expect(trigger).toHaveTextContent("List");

    trigger.focus();
    await user.keyboard("{Enter}");

    const viewGroup = await screen.findByRole("group", { name: "View" });
    const sortGroup = screen.getByRole("group", { name: "Sort by" });
    const groupByGroup = screen.getByRole("group", { name: "Group by" });
    const orderGroup = screen.getByRole("group", { name: "Order" });

    expect(within(viewGroup).getByRole("button", { name: "List" })).toHaveAttribute("aria-pressed", "true");
    expect(within(viewGroup).getByRole("button", { name: "Tree" })).toHaveAttribute("aria-pressed", "false");
    expect(within(sortGroup).getByRole("button", { name: "Path" })).toHaveAttribute("aria-pressed", "true");
    expect(within(sortGroup).getByRole("button", { name: "Name" })).toBeEnabled();
    expect(within(groupByGroup).getByRole("button", { name: "Staged & Unstaged" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(groupByGroup).getByRole("button", { name: "Tracked & Untracked" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(within(orderGroup).getByRole("button", { name: "Unstaged first" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(orderGroup).getByRole("button", { name: "Staged first" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    // Every enabled option carries the shared visible focus-ring class.
    for (const btn of [
      ...within(viewGroup).getAllByRole("button"),
      ...within(sortGroup).getAllByRole("button"),
      ...within(groupByGroup).getAllByRole("button"),
      ...within(orderGroup).getAllByRole("button"),
    ]) {
      expect(btn.className).toContain("focus-visible:ring-2");
    }

    const nameBtn = within(sortGroup).getByRole("button", { name: "Name" });
    nameBtn.focus();
    await user.keyboard("{Enter}");
    expect(props.onSortChange).toHaveBeenCalledWith(FileListSort.Name);

    const trackedBtn = within(groupByGroup).getByRole("button", { name: "Tracked & Untracked" });
    trackedBtn.focus();
    await user.keyboard(" ");
    expect(props.onGroupByChange).toHaveBeenCalledWith(StagingGroupBy.TrackedUntracked);

    await user.click(within(orderGroup).getByRole("button", { name: "Staged first" }));
    expect(props.onStagingOrderChange).toHaveBeenCalledWith(StagingOrder.StagedFirst);

    await user.click(within(viewGroup).getByRole("button", { name: "Tree" }));
    expect(props.onViewChange).toHaveBeenCalledWith(FileListView.Tree);
  });

  it("disables Sort by in Tree view and adapts Order labels for Tracked & Untracked grouping", async () => {
    const user = userEvent.setup();
    const { props } = renderPopover({
      view: FileListView.Tree,
      groupBy: StagingGroupBy.TrackedUntracked,
      trackedOrder: TrackedOrder.UntrackedFirst,
    });

    const trigger = screen.getByRole("button", { name: "Display options: Tree" });
    expect(trigger).toHaveTextContent("Tree");
    await user.click(trigger);

    const sortGroup = await screen.findByRole("group", { name: "Sort by" });
    expect(within(sortGroup).getByRole("button", { name: "Path" })).toBeDisabled();
    expect(within(sortGroup).getByRole("button", { name: "Name" })).toBeDisabled();

    const orderGroup = screen.getByRole("group", { name: "Order" });
    expect(within(orderGroup).getByRole("button", { name: "Tracked first" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(within(orderGroup).getByRole("button", { name: "Untracked first" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(within(orderGroup).getByRole("button", { name: "Tracked first" }));
    expect(props.onTrackedOrderChange).toHaveBeenCalledWith(TrackedOrder.TrackedFirst);
  });

  it("hides Group by and Order when showGrouping is false", async () => {
    const user = userEvent.setup();
    renderPopover({ showGrouping: false });

    await user.click(screen.getByRole("button", { name: "Display options: List" }));
    expect(await screen.findByRole("group", { name: "View" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Sort by" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Group by" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Order" })).not.toBeInTheDocument();
  });
});
