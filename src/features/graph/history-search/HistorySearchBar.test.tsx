import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitNode } from "@/lib/api";
import { useUi } from "@/store/ui";
import { isMac } from "@/lib/platform";
import { HistorySearchBar } from "./HistorySearchBar";

const revealCommit = vi.hoisted(() => vi.fn(async (_id: string) => {}));
vi.mock("@/store/guardedExits", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/guardedExits")>()),
  revealCommitGuarded: revealCommit,
}));

beforeEach(() => {
  revealCommit.mockClear();
  useUi.setState({
    histSearchOpen: false,
    histQuery: "",
    histFilter: "all",
    histFilterOpen: false,
    // Escape stands down while an overlay owns it, so leaking one from a prior
    // test would silently disable the Escape cases below.
    confirm: null,
    settingsOpen: false,
  });
});

const match = {
  id: "c2",
  shortId: "c2",
  summary: "beta feature",
  authorName: "Ann",
} as CommitNode;

// The collapsed toolbar must be exactly the h-12 row + its own divider (48px, to
// match the right panel / review headers); when the filter chips open, the
// divider moves to the chips row so there's still a single bottom border.
describe("HistorySearchBar divider", () => {
  it("puts the bottom border on the h-12 row when the filter chips are closed", () => {
    const { container } = render(<HistorySearchBar countLabel="10 commits" selectedCount={0} matches={null} />);
    const row = container.querySelector(".h-12")!;
    expect(row.className).toContain("border-b");
    // No second (chips) row exists to carry a divider.
    expect(container.querySelectorAll(".border-b")).toHaveLength(1);
  });

  it("moves the border to the chips row when the filter is open", () => {
    useUi.setState({ histFilterOpen: true });
    const { container } = render(<HistorySearchBar countLabel="10 commits" selectedCount={0} matches={null} />);
    const row = container.querySelector(".h-12")!;
    expect(row.className).not.toContain("border-b");
    // Exactly one bottom divider overall — now on the chips row.
    expect(container.querySelectorAll(".border-b")).toHaveLength(1);
  });
});

// While a text query is active the bar shows the matched commits as a
// clickable list, so a hit is one click away instead of a scroll hunt
// through the dimmed graph.
describe("HistorySearchBar quick results panel", () => {
  it("lists the matches while the search is open with a query", () => {
    useUi.setState({ histSearchOpen: true, histQuery: "beta" });
    render(<HistorySearchBar countLabel="1 match" selectedCount={0} matches={[match]} />);
    expect(screen.getByRole("button", { name: /beta feature/ })).toBeInTheDocument();
  });

  it("shows the empty state when the query matches nothing", () => {
    useUi.setState({ histSearchOpen: true, histQuery: "zzz" });
    render(<HistorySearchBar countLabel="0 matches" selectedCount={0} matches={[]} />);
    expect(screen.getByText("No matching commits.")).toBeInTheDocument();
  });

  it("renders no panel without a text query", () => {
    useUi.setState({ histSearchOpen: true, histQuery: "" });
    render(<HistorySearchBar countLabel="10 commits" selectedCount={0} matches={null} />);
    expect(screen.queryByText("No matching commits.")).not.toBeInTheDocument();
  });
});

describe("HistorySearchBar Return", () => {
  const commit = (id: string, summary: string) =>
    ({ id, shortId: id, summary, body: "", authorName: "Ann", authorEmail: "", parents: [], refs: [] }) as unknown as CommitNode;
  const matches = [commit("c1", "beta feature"), commit("c2", "beta fix")];
  const press = (histQuery: string, init: Record<string, unknown> = {}) => {
    useUi.setState({ histSearchOpen: true, histQuery });
    render(<HistorySearchBar countLabel="2 matches" selectedCount={0} matches={matches} />);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Search commits" }), { key: "Enter", ...init });
  };

  it("jumps to the first result", async () => {
    press("beta");
    await waitFor(() => expect(revealCommit).toHaveBeenCalledExactlyOnceWith("c1"));
  });

  it("skips results that no longer match what is typed", async () => {
    press("beta fix");
    await waitFor(() => expect(revealCommit).toHaveBeenCalledExactlyOnceWith("c2"));
  });

  it("does nothing without a match, with a modifier, or while confirming IME input", () => {
    press("zzz");
    cleanup();
    press("beta", { metaKey: true });
    cleanup();
    press("beta", { keyCode: 229 });
    expect(revealCommit).not.toHaveBeenCalled();
  });
});

// Quick search (this graph) and repo-wide search are alternatives — opening
// one closes the other so both surfaces are never up together.
describe("HistorySearchBar — mutually exclusive search modes", () => {
  const quickButton = () => screen.getByRole("button", { name: "Search commits" });
  const advancedButton = () => screen.getByRole("button", { name: "Search entire repository" });

  it("closes the quick search when the repo-wide search opens", () => {
    useUi.setState({ histSearchOpen: true });
    render(<HistorySearchBar countLabel="10 commits" selectedCount={0} matches={null} />);
    expect(quickButton()).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(advancedButton());
    expect(advancedButton()).toHaveAttribute("aria-pressed", "true");
    expect(quickButton()).toHaveAttribute("aria-pressed", "false");
  });

  it("closes the repo-wide search when the quick search opens", () => {
    render(<HistorySearchBar countLabel="10 commits" selectedCount={0} matches={null} />);
    fireEvent.click(advancedButton());
    expect(advancedButton()).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(quickButton());
    expect(quickButton()).toHaveAttribute("aria-pressed", "true");
    expect(advancedButton()).toHaveAttribute("aria-pressed", "false");
  });
});

// GL-346: keyboard navigation parks focus on the commit list, so Escape has to
// close the search from wherever focus sits — not just from inside the input.
describe("HistorySearchBar Escape", () => {
  it("closes the quick search when focus is elsewhere", () => {
    useUi.setState({ histSearchOpen: true, histQuery: "aaa" });
    render(<HistorySearchBar countLabel="6 matches" selectedCount={0} matches={null} />);

    fireEvent.keyDown(document.body, { key: "Escape", keyCode: 229 }); // cancels an IME composition
    expect(useUi.getState().histSearchOpen).toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });

    expect(useUi.getState().histSearchOpen).toBe(false);
    expect(useUi.getState().histQuery).toBe("");
  });

  it("closes it exactly once when the input itself is focused", () => {
    useUi.setState({ histSearchOpen: true, histQuery: "aaa" });
    render(<HistorySearchBar countLabel="6 matches" selectedCount={0} matches={null} />);

    fireEvent.keyDown(screen.getAllByLabelText("Search commits")[0], { key: "Escape" });

    // A second toggle would have reopened it.
    expect(useUi.getState().histSearchOpen).toBe(false);
  });

  it("leaves Escape to an open dialog", () => {
    useUi.setState({ histSearchOpen: true, confirm: { title: "Reset?", onConfirm: () => {} } });
    render(<HistorySearchBar countLabel="6 matches" selectedCount={0} matches={null} />);

    fireEvent.keyDown(document.body, { key: "Escape" });

    expect(useUi.getState().histSearchOpen).toBe(true);
  });
});

// ⌘F is dispatched through the registry on the bubble phase, so it must not
// steal the chord from the terminal or fire under an overlay — and Ctrl+F must
// not work on macOS (nor ⌘F off it).
describe("HistorySearchBar find shortcut", () => {
  const find = (init: Record<string, unknown>, target: Document | HTMLElement = document.body) =>
    fireEvent.keyDown(target, { code: "KeyF", key: "f", ...init });

  it("opens the quick search with the platform's modifier only", () => {
    render(<HistorySearchBar countLabel="10 commits" selectedCount={0} matches={null} />);

    find(isMac ? { ctrlKey: true } : { metaKey: true });
    expect(useUi.getState().histSearchOpen).toBe(false);

    find(isMac ? { metaKey: true } : { ctrlKey: true });
    expect(useUi.getState().histSearchOpen).toBe(true);
  });

  it("stands down under an overlay", () => {
    useUi.setState({ settingsOpen: true });
    render(<HistorySearchBar countLabel="10 commits" selectedCount={0} matches={null} />);

    find(isMac ? { metaKey: true } : { ctrlKey: true });

    expect(useUi.getState().histSearchOpen).toBe(false);
  });

  it("leaves the chord to the terminal", () => {
    const { container } = render(
      <div>
        <div data-terminal-host>
          <textarea data-testid="pty" />
        </div>
        <HistorySearchBar countLabel="10 commits" selectedCount={0} matches={null} />
      </div>,
    );
    void container;

    find(isMac ? { metaKey: true } : { ctrlKey: true }, screen.getByTestId("pty"));

    expect(useUi.getState().histSearchOpen).toBe(false);
  });
});

// The bug this replaced: the listener was registered on the bubble phase, and a
// handler between the input and the document stopped the key before it got
// there — Escape fired in capture and never reached the bubble listener.
describe("HistorySearchBar Escape survives a propagation stopper", () => {
  it("closes even when an ancestor stops propagation", () => {
    useUi.setState({ histSearchOpen: true, histQuery: "aaa" });
    render(
      <div onKeyDown={(e) => e.stopPropagation()}>
        <HistorySearchBar countLabel="6 matches" selectedCount={0} matches={null} />
      </div>,
    );

    fireEvent.keyDown(screen.getAllByLabelText("Search commits")[0], { key: "Escape" });

    expect(useUi.getState().histSearchOpen).toBe(false);
  });
});

describe("HistorySearchBar columns trigger and context menu", () => {
  it("opens the columns popover from the toolbar button and opens GraphColumns menu on right-click", () => {
    useUi.getState().resetGraphColumns();
    useUi.setState({ menu: null });
    const { container } = render(
      <HistorySearchBar countLabel="10 commits" selectedCount={0} matches={null} />,
    );

    const columnsBtn = screen.getByRole("button", { name: "Customize columns" });
    fireEvent.click(columnsBtn);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    const bar = container.querySelector(".h-12")!;
    fireEvent.contextMenu(bar, { clientX: 140, clientY: 44 });
    expect(useUi.getState().menu).toEqual({
      kind: "graphColumns",
      state: { x: 140, y: 44 },
    });
  });

  it("leaves native right-click menu intact on the search input", () => {
    useUi.setState({ histSearchOpen: true, menu: null });
    render(<HistorySearchBar countLabel="10 commits" selectedCount={0} matches={null} />);

    const input = screen.getByRole("textbox", { name: "Search commits" });
    fireEvent.contextMenu(input, { clientX: 80, clientY: 20 });
    expect(useUi.getState().menu).toBeNull();
  });

  it("closes only the columns popover on Escape without dismissing an open quick search", () => {
    useUi.setState({ histSearchOpen: true, histQuery: "alpha" });
    render(<HistorySearchBar countLabel="1 match" selectedCount={0} matches={null} />);

    fireEvent.click(screen.getByRole("button", { name: "Customize columns" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(useUi.getState().histSearchOpen).toBe(true);
    expect(useUi.getState().histQuery).toBe("alpha");
  });
});
