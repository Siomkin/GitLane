import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNotifications } from "@/store/notifications";
import { useRepo } from "@/store/repo";
import { useUi, contextMenuOf, stashMenuOf, tagMenuOf, worktreeMenuOf } from "@/store/ui";
import { BranchRow, StashRow, TreeGroupRow, WorktreeRow } from "./rows";

// Row contract tests (GL-192): each navigator row owns a distinct
// navigation/menu/keyboard contract — locked here against the monolithic
// rows.tsx before the per-row split, and kept green after it.

const realRevealCommit = useRepo.getState().revealCommit;
const realOpenWorktree = useRepo.getState().openWorktree;
const realRevealStash = useRepo.getState().revealStash;

beforeEach(() => {
  useRepo.setState({
    // Pins are stored per repo, so the pin action needs an open repo to key on.
    summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
    revealCommit: realRevealCommit,
    openWorktree: realOpenWorktree,
    revealStash: realRevealStash,
  });
  useUi.setState({
    navOpen: true,
    navPinned: false,
    menu: null,
    draggingFrom: null,
    pinnedNavRefsByRepo: {},
  });
});

/** The row drag is a pointer gesture (issue #717's native file drag disabled
 * HTML5 dnd): press the row and move past the threshold — the gesture is live
 * (draggingFrom set) while the test asserts. */
const dragRow = (row: Element) => {
  fireEvent.pointerDown(row, { button: 0, clientX: 5, clientY: 5 });
  fireEvent.pointerMove(row, { clientX: 30, clientY: 30 });
};

/** Release a live drag over a neutral spot — no target under it, so the
 * controller clears the drag without opening a menu — and close the gesture
 * boundary (the release arms a click-swallow; a pointerdown retires it). */
const releaseNeutral = () => {
  fireEvent.pointerUp(document.body, { clientX: 30, clientY: 30 });
  fireEvent.pointerDown(document.body, { clientX: 0, clientY: 0 });
  fireEvent.pointerUp(document.body, { clientX: 0, clientY: 0 });
};

describe("BranchRow", () => {
  it("navigates to the ref tip on click and closes the navigator", () => {
    const revealCommit = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ revealCommit });

    render(<BranchRow name="feature" kind="local" oid="abc123" />);
    fireEvent.click(screen.getByText("feature"));

    expect(revealCommit).toHaveBeenCalledWith("abc123");
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("keeps the sidebar pinned when clicking a nested branch leaf in pinned mode", () => {
    const revealCommit = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ revealCommit });
    useUi.setState({ navPinned: true, navOpen: false });

    render(
      <BranchRow
        name="feature/payment"
        kind="local"
        oid="abc123"
        depth={1}
        displayName="payment"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reveal local feature/payment" }));

    expect(revealCommit).toHaveBeenCalledWith("abc123");
    expect(useUi.getState().navPinned).toBe(true);
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("activates from the keyboard with Enter and Space, preventing the default", () => {
    const revealCommit = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ revealCommit });

    render(<BranchRow name="feature" kind="local" oid="abc123" />);
    const row = screen.getByRole("button", { name: "Reveal local feature" });

    expect(fireEvent.keyDown(row, { key: "Enter" })).toBe(false);
    expect(revealCommit).toHaveBeenCalledWith("abc123");
    expect(fireEvent.keyDown(row, { key: " " })).toBe(false);
    expect(revealCommit).toHaveBeenCalledTimes(2);
  });

  it("labels the checked-out branch row as current for screen readers", () => {
    render(<BranchRow name="main" kind="local" oid="abc123" isCurrent />);
    expect(screen.getByRole("button", { name: "Current local main" })).toBeInTheDocument();
  });

  it("opens the branch context menu on right-click", () => {
    render(<BranchRow name="feature" kind="local" oid="abc123" />);
    fireEvent.contextMenu(screen.getByText("feature"));

    expect(contextMenuOf(useUi.getState())).toMatchObject({ branch: "feature", isCurrent: false });
    expect(tagMenuOf(useUi.getState())).toBeNull();
  });

  it("routes a tag row's right-click to the tag menu, keyed on the tagged oid", () => {
    render(<BranchRow name="v1.0" kind="tag" oid="commit123" refOid="tag123" />);
    fireEvent.contextMenu(screen.getByText("v1.0"));

    expect(tagMenuOf(useUi.getState())).toMatchObject({
      name: "v1.0",
      sha: "commit123",
      refOid: "tag123",
    });
    expect(contextMenuOf(useUi.getState())).toBeNull();
  });

  it("ignores a tag right-click when the oid is unknown", () => {
    render(<BranchRow name="v1.0" kind="tag" />);
    fireEvent.contextMenu(screen.getByText("v1.0"));
    expect(tagMenuOf(useUi.getState())).toBeNull();
    expect(contextMenuOf(useUi.getState())).toBeNull();
  });

  it("drags a local branch as a local ref; tags are not drag sources", () => {
    render(<BranchRow name="feature" kind="local" oid="abc123" />);
    dragRow(screen.getByText("feature"));
    expect(useUi.getState().draggingFrom).toEqual({ name: "feature", kind: "local" });
    releaseNeutral();

    // Unmount the first tree before rendering the second — colliding labels
    // between two mounted rows would make the queries ambiguous.
    cleanup();
    useUi.setState({ draggingFrom: null });
    render(<BranchRow name="v1.0" kind="tag" oid="tag123" />);
    dragRow(screen.getByText("v1.0"));
    expect(useUi.getState().draggingFrom).toBeNull();
    releaseNeutral();
  });

  it("reports isCurrent in the context-menu payload for the checked-out branch", () => {
    render(<BranchRow name="main" kind="local" oid="abc123" isCurrent />);
    fireEvent.contextMenu(screen.getByText("main"));
    expect(contextMenuOf(useUi.getState())).toMatchObject({ branch: "main", isCurrent: true });
  });

  it("closes the navigator without navigating when the row has no oid", () => {
    const revealCommit = vi.fn();
    useRepo.setState({ revealCommit });

    render(<BranchRow name="feature" kind="local" />);
    fireEvent.click(screen.getByText("feature"));

    expect(revealCommit).not.toHaveBeenCalled();
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("keeps the current-branch glyph even when a worktree name is passed", () => {
    // Glyph precedence: the checked-out branch's check always wins — the
    // worktree marker is only for branches parked in ANOTHER worktree.
    render(<BranchRow name="main" kind="local" oid="abc123" isCurrent worktree="repo-main" />);
    expect(screen.getByRole("button", { name: "Current local main" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Checked out in worktree/)).not.toBeInTheDocument();
  });

  it("toggles the pin from the hover pin button without navigating", () => {
    const revealCommit = vi.fn();
    useRepo.setState({ revealCommit });

    render(<BranchRow name="feature" kind="local" oid="abc123" />);
    fireEvent.click(screen.getByRole("button", { name: "Pin feature to top" }));

    // The pin key is kind-scoped so a tag named "feature" can't collide.
    expect(useUi.getState().pinnedNavRefsByRepo).toEqual({ "/r": { "local|feature": true } });
    expect(revealCommit).not.toHaveBeenCalled();
    expect(useUi.getState().navOpen).toBe(true);
  });

  it("keeps the pin control outside the row's interactive element", () => {
    // The pin is a sibling of the reveal control, not a child: a real <button>
    // inside role="button" announces as a button within a button. This is the
    // structural guarantee behind the click/drag isolation asserted below.
    render(<BranchRow name="feature" kind="local" oid="abc123" />);
    const row = screen.getByRole("button", { name: "Reveal local feature" });
    const pin = screen.getByRole("button", { name: "Pin feature to top" });

    expect(row).not.toContainElement(pin);
    expect(row.querySelector("button")).toBeNull();
    // Both remain reachable — two actions, two tab stops.
    expect(row).toHaveAttribute("tabIndex", "0");
    expect(pin).not.toHaveAttribute("tabIndex", "-1");
  });

  it("does not reveal when the pin is activated from the keyboard", () => {
    const revealCommit = vi.fn();
    useRepo.setState({ revealCommit });

    render(<BranchRow name="feature" kind="local" oid="abc123" />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Pin feature to top" }), { key: "Enter" });

    expect(revealCommit).not.toHaveBeenCalled();
  });

  it("does not start a ref drag from the pin control", () => {
    // The pin is a sibling of the row's interactive element, so a press on it
    // never reaches the row's drag source — dragging the pin drags nothing.
    render(<BranchRow name="feature" kind="local" oid="abc123" />);
    const pin = screen.getByRole("button", { name: "Pin feature to top" });

    expect(pin).toHaveAttribute("draggable", "false");
    dragRow(pin);
    releaseNeutral();
    expect(useUi.getState().draggingFrom).toBeNull();
  });

  it("keeps pins of one repo out of another", () => {
    // Ref names are not unique across repos: a flat pin map would pin `feature`
    // in every repository that has a branch by that name.
    useUi.setState({ pinnedNavRefsByRepo: { "/other": { "local|feature": true } } });
    render(<BranchRow name="feature" kind="local" oid="abc123" />);

    fireEvent.click(screen.getByRole("button", { name: "Pin feature to top" }));

    expect(useUi.getState().pinnedNavRefsByRepo).toEqual({
      "/other": { "local|feature": true },
      "/r": { "local|feature": true },
    });
  });

  it("ignores a pin toggle when no repo is open", () => {
    useRepo.setState({ summary: null });
    render(<BranchRow name="feature" kind="local" oid="abc123" />);

    fireEvent.click(screen.getByRole("button", { name: "Pin feature to top" }));

    expect(useUi.getState().pinnedNavRefsByRepo).toEqual({});
  });

  it("unpins a pinned row from the same button", () => {
    useUi.setState({ pinnedNavRefsByRepo: { "/r": { "tag|v1.0": true } } });
    render(<BranchRow name="v1.0" kind="tag" oid="tag123" pinned />);
    fireEvent.click(screen.getByRole("button", { name: "Unpin v1.0" }));
    expect(useUi.getState().pinnedNavRefsByRepo).toEqual({ "/r": {} });
  });

  it("hides the leading glyph when the pin button is focus-visible and prevents mouse focus on pin click", () => {
    render(<BranchRow name="hotfix/minor" kind="local" oid="abc123" pinned />);
    const row = screen.getByRole("button", { name: "Reveal local hotfix/minor" });
    const pin = screen.getByRole("button", { name: "Unpin hotfix/minor" });
    const glyphSlot = row.firstElementChild as HTMLElement;

    expect(glyphSlot.className).toContain("group-has-[button:focus-visible]:opacity-0");
    const mouseDown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    pin.dispatchEvent(mouseDown);
    expect(mouseDown.defaultPrevented).toBe(true);
  });

  it("shows the sync badge for a local branch and the worktree glyph when parked elsewhere", () => {
    render(
      <BranchRow
        name="feature"
        kind="local"
        oid="abc123"
        sync={{ status: "ahead", upstream: "origin/feature", ahead: 2, behind: 0 }}
        worktree="repo-feature"
      />,
    );
    expect(screen.getByText("↑2")).toBeInTheDocument();
    expect(screen.getByLabelText("Checked out in worktree repo-feature")).toBeInTheDocument();
  });

  it("indents nested leaf rows, shifts the hover pin control, and preserves full ref identity", () => {
    const revealCommit = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ revealCommit });

    const { container } = render(
      <BranchRow
        name="feature/sub/payment"
        kind="local"
        oid="abc123"
        depth={2}
        displayName="payment"
      />,
    );

    // Displays relative leaf label while preserving full ref name for a11y, drag, click, pin, and menu.
    expect(screen.getByText("payment")).toBeInTheDocument();
    expect(screen.queryByText("feature/sub/payment")).not.toBeInTheDocument();

    const row = screen.getByRole("button", { name: "Reveal local feature/sub/payment" });
    const pin = screen.getByRole("button", { name: "Pin feature/sub/payment to top" });
    expect(row.style.paddingLeft).toBe("40px");
    expect(pin.style.left).toBe("40px");

    // Two subtle vertical indent guide hairlines at 14px and 30px.
    const guides = Array.from(container.querySelectorAll('span[aria-hidden="true"]')) as HTMLElement[];
    expect(guides.map((g) => g.style.left)).toEqual(["14px", "30px"]);

    fireEvent.click(row);
    expect(revealCommit).toHaveBeenCalledWith("abc123");

    fireEvent.contextMenu(row);
    expect(contextMenuOf(useUi.getState())).toMatchObject({
      branch: "feature/sub/payment",
      isCurrent: false,
    });

    // The full ref name is the drag source, not the displayed leaf label.
    dragRow(row);
    expect(useUi.getState().draggingFrom).toEqual({ name: "feature/sub/payment", kind: "local" });
    releaseNeutral();

    fireEvent.click(pin);
    expect(useUi.getState().pinnedNavRefsByRepo).toEqual({
      "/r": { "local|feature/sub/payment": true },
    });
  });

  it("caps visual indentation and indent guides at depth 6", () => {
    const { container } = render(
      <BranchRow
        name="a/b/c/d/e/f/g/h/leaf"
        kind="local"
        oid="abc123"
        depth={8}
        displayName="leaf"
      />,
    );

    const row = screen.getByRole("button", { name: "Reveal local a/b/c/d/e/f/g/h/leaf" });
    const pin = screen.getByRole("button", { name: "Pin a/b/c/d/e/f/g/h/leaf to top" });
    expect(row.style.paddingLeft).toBe("104px");
    expect(pin.style.left).toBe("104px");

    const guides = Array.from(container.querySelectorAll('span[aria-hidden="true"]')) as HTMLElement[];
    expect(guides).toHaveLength(6);
    expect(guides.map((g) => g.style.left)).toEqual(["14px", "30px", "46px", "62px", "78px", "94px"]);
  });

  it("renders hoisted slashed refs with a dimmed prefix and highlights queries across the slash boundary", () => {
    const { rerender } = render(
      <BranchRow
        name="feature/login"
        kind="local"
        oid="abc123"
        isCurrent
        dimmedPrefix="feature/"
        displayName="login"
        query=""
      />,
    );

    const labelEl = screen.getByRole("button", { name: "Current local feature/login" }).querySelector("[data-truncate]")!;
    expect(labelEl.textContent).toBe("feature/login");
    expect(labelEl.firstElementChild).toHaveTextContent("feature/");
    expect(labelEl.firstElementChild?.className).toMatch(/text-neutral-400/);

    // Query spanning prefix and leaf highlights across the boundary while keeping prefix dimming.
    rerender(
      <BranchRow
        name="feature/login"
        kind="local"
        oid="abc123"
        isCurrent
        dimmedPrefix="feature/"
        displayName="login"
        query="feature/log"
      />,
    );
    const marks = Array.from(labelEl.querySelectorAll("mark")).map((m) => m.textContent);
    expect(marks).toEqual(["feature/", "log"]);
    expect(labelEl.textContent).toBe("feature/login");
    expect(labelEl.firstElementChild?.className).toMatch(/text-neutral-400/);

    // Query matching mid-string preserves unmatched prefix/suffix text around the highlight.
    rerender(
      <BranchRow
        name="feature/login"
        kind="local"
        oid="abc123"
        isCurrent
        dimmedPrefix="feature/"
        displayName="login"
        query="log"
      />,
    );
    expect(Array.from(labelEl.querySelectorAll("mark")).map((m) => m.textContent)).toEqual(["log"]);
    expect(labelEl.textContent).toBe("feature/login");

    // Query >= 3 chars with no match renders plain dimmed prefix + leaf without <mark>.
    rerender(
      <BranchRow
        name="feature/login"
        kind="local"
        oid="abc123"
        isCurrent
        dimmedPrefix="feature/"
        displayName="login"
        query="zzz"
      />,
    );
    expect(labelEl.querySelectorAll("mark")).toHaveLength(0);
    expect(labelEl.textContent).toBe("feature/login");
    expect(labelEl.firstElementChild).toHaveTextContent("feature/");
  });
});

describe("TreeGroupRow", () => {
  it("renders expanded and collapsed state with accessible labels, leaf count, and chevron rotation", () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <TreeGroupRow label="feature" count={3} depth={0} expanded onToggle={onToggle} />,
    );

    const expandedBtn = screen.getByRole("button", { name: "Collapse feature (3)" });
    expect(expandedBtn).toHaveAttribute("aria-expanded", "true");
    expect(expandedBtn).toHaveTextContent("feature");
    expect(expandedBtn).toHaveTextContent("3");
    expect(expandedBtn.querySelector("svg")?.getAttribute("class")).toMatch(/rotate-90/);

    fireEvent.click(expandedBtn);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <TreeGroupRow label="feature" count={3} depth={0} expanded={false} onToggle={onToggle} />,
    );
    const collapsedBtn = screen.getByRole("button", { name: "Expand feature (3)" });
    expect(collapsedBtn).toHaveAttribute("aria-expanded", "false");
    expect(collapsedBtn.querySelector("svg")?.getAttribute("class")).not.toMatch(/rotate-90/);
  });

  it("indents with guide hairlines capped at depth 6 and highlights matching search queries", () => {
    const { container, rerender } = render(
      <TreeGroupRow label="release/v1.2" count={2} depth={2} expanded query="v1.2" onToggle={vi.fn()} />,
    );

    const btn = screen.getByRole("button", { name: "Collapse release/v1.2 (2)" });
    expect(btn.style.paddingLeft).toBe("40px");
    const guides = Array.from(container.querySelectorAll('span[aria-hidden="true"]')) as HTMLElement[];
    expect(guides.map((g) => g.style.left)).toEqual(["14px", "30px"]);
    expect(Array.from(btn.querySelectorAll("mark")).map((m) => m.textContent)).toEqual(["v1.2"]);

    rerender(<TreeGroupRow label="deep" count={1} depth={9} expanded onToggle={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Collapse deep (1)" }).style.paddingLeft).toBe("104px");
    expect(container.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(6);
  });
});

describe("WorktreeRow", () => {
  const wt = {
    name: "repo-feature",
    path: "/work/repo-feature",
    branch: "feature",
    isMain: false,
    bare: false,
    prunable: false,
    locked: false,
  };
  const props = { wt, oid: "abc123", isActive: false, label: "feature" };

  it("reveals the worktree's tip on click and closes the navigator (no app switch)", () => {
    const openWorktree = vi.fn();
    const revealCommit = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ openWorktree, revealCommit });

    render(<WorktreeRow {...props} />);
    fireEvent.click(screen.getByText("feature"));

    // Same navigate-and-highlight behaviour as the branch rows — switching the
    // app to the worktree lives on the kebab menu now, not the row click.
    expect(revealCommit).toHaveBeenCalledWith("abc123");
    expect(openWorktree).not.toHaveBeenCalled();
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("reveals from the keyboard with Enter and Space, preventing the default", () => {
    const revealCommit = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ revealCommit });

    render(<WorktreeRow {...props} />);
    const row = screen.getByRole("button", { name: "Reveal worktree feature" });

    // fireEvent returns false when preventDefault was called — Space must not
    // scroll and Enter must not double-fire through native activation.
    expect(fireEvent.keyDown(row, { key: "Enter" })).toBe(false);
    expect(revealCommit).toHaveBeenCalledTimes(1);
    expect(fireEvent.keyDown(row, { key: " " })).toBe(false);
    expect(revealCommit).toHaveBeenCalledTimes(2);
  });

  it("labels the already-open worktree as current and still reveals its tip on click", () => {
    const revealCommit = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ revealCommit });

    render(<WorktreeRow {...props} isActive />);
    expect(screen.getByRole("button", { name: "Current worktree feature" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("feature"));

    expect(revealCommit).toHaveBeenCalledWith("abc123");
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("opens the worktree menu from the kebab WITHOUT revealing the row", () => {
    const revealCommit = vi.fn();
    useRepo.setState({ revealCommit });

    render(<WorktreeRow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Worktree actions for feature" }));

    expect(worktreeMenuOf(useUi.getState())).toMatchObject({
      path: "/work/repo-feature",
      name: "feature",
      isMain: false,
    });
    expect(revealCommit).not.toHaveBeenCalled();
    // The kebab's menu does not close the navigator; only revealing does.
    expect(useUi.getState().navOpen).toBe(true);
  });

  it("keeps the kebab outside the row's interactive element", () => {
    render(<WorktreeRow {...props} />);
    const row = screen.getByRole("button", { name: "Reveal worktree feature" });
    const kebab = screen.getByRole("button", { name: "Worktree actions for feature" });
    expect(row).not.toContainElement(kebab);
    expect(row.querySelector("button")).toBeNull();
  });

  it("stops kebab keyboard events from revealing the row", () => {
    const revealCommit = vi.fn();
    useRepo.setState({ revealCommit });

    render(<WorktreeRow {...props} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Worktree actions for feature" }), {
      key: "Enter",
    });
    expect(revealCommit).not.toHaveBeenCalled();
  });

  it("opens the same worktree menu on right-click", () => {
    render(<WorktreeRow {...props} />);
    fireEvent.contextMenu(screen.getByText("feature"));
    expect(worktreeMenuOf(useUi.getState())).toMatchObject({ path: "/work/repo-feature" });
  });
});

describe("StashRow", () => {
  const stash = {
    index: 0,
    message: "WIP on feature",
    oid: "stash123",
    timestamp: 1,
    baseOid: "base123",
    baseTimestamp: 1,
    context: [],
  };

  it("reveals the stash's graph row on click and closes the navigator", () => {
    const revealStash = vi.fn();
    useRepo.setState({ revealStash });

    render(<StashRow stash={stash} />);
    fireEvent.click(screen.getByText("WIP on feature"));

    expect(revealStash).toHaveBeenCalledWith("stash123");
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("reveals the stash from the keyboard with Enter, preventing the default", () => {
    const revealStash = vi.fn();
    useRepo.setState({ revealStash });

    render(<StashRow stash={stash} />);
    const row = screen.getByRole("button", { name: "Reveal stash WIP on feature" });

    expect(fireEvent.keyDown(row, { key: "Enter" })).toBe(false);
    expect(revealStash).toHaveBeenCalledWith("stash123");
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("opens the stash menu on right-click, keeping the navigator open", () => {
    render(<StashRow stash={stash} />);
    fireEvent.contextMenu(screen.getByText("WIP on feature"));

    expect(stashMenuOf(useUi.getState())).toMatchObject({ oid: "stash123", message: "WIP on feature" });
    expect(useUi.getState().navOpen).toBe(true);
  });

  it("shows the stash index as the trailing mono badge", () => {
    render(<StashRow stash={stash} />);
    expect(screen.getByText("{0}")).toBeInTheDocument();
  });

  it("opens inline rename from the pencil button without triggering reveal, and saves or toasts errors", async () => {
    const realRenameStash = useRepo.getState().renameStash;
    const revealStash = vi.fn();
    const renameStash = vi.fn().mockResolvedValue("Renamed stash");
    useRepo.setState({ revealStash, renameStash });
    useUi.setState({ renamingStash: null });
    useNotifications.setState({ toasts: [] });

    try {
      render(<StashRow stash={stash} />);
      const pencil = screen.getByRole("button", { name: "Rename stash" });
      fireEvent.keyDown(pencil, { key: "Enter" });
      expect(revealStash).not.toHaveBeenCalled();

      fireEvent.click(pencil);
      expect(revealStash).not.toHaveBeenCalled();
      expect(useUi.getState().navOpen).toBe(true);
      expect(useUi.getState().renamingStash).toEqual({ oid: "stash123", surface: "navigator" });

      // While renaming, row-level Enter must not reveal the stash.
      const row = screen.getByRole("button", { name: "Reveal stash WIP on feature" });
      fireEvent.keyDown(row, { key: "Enter" });
      expect(revealStash).not.toHaveBeenCalled();

      // Confirming a new name calls renameStash and closes the editor.
      const input = screen.getByRole("textbox", { name: "Rename stash" });
      fireEvent.change(input, { target: { value: "renamed from nav" } });
      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });
      expect(renameStash).toHaveBeenCalledWith("stash123", "renamed from nav");
      expect(useUi.getState().renamingStash).toBeNull();

      // A failing rename toasts the error and closes the editor.
      renameStash.mockRejectedValueOnce(new Error("stash gone"));
      fireEvent.click(screen.getByRole("button", { name: "Rename stash" }));
      const input2 = screen.getByRole("textbox", { name: "Rename stash" });
      fireEvent.change(input2, { target: { value: "will fail" } });
      await act(async () => {
        fireEvent.keyDown(input2, { key: "Enter" });
      });
      expect(useUi.getState().renamingStash).toBeNull();
      expect(useNotifications.getState().toasts).toEqual([
        expect.objectContaining({ kind: "error" }),
      ]);
    } finally {
      useRepo.setState({ renameStash: realRenameStash });
      useUi.setState({ renamingStash: null });
      useNotifications.setState({ toasts: [] });
    }
  });
});

describe("BranchRow tag remote status badge", () => {
  it("renders synced, localOnly, and diverged badges on tag rows and none when unknown", () => {
    const A = "a".repeat(40);
    const B = "b".repeat(40);
    useRepo.setState({
      remoteTags: {
        remote: "origin",
        status: "ready",
        tags: {
          "v1.0.0": { oid: A, peeledOid: null },
          "v2.0.0": { oid: B, peeledOid: null },
        },
        truncated: false,
        pushMatchesFetch: true,
        checkedAt: 1,
        error: null,
      },
    });
    const { container } = render(
      <>
        <BranchRow name="v1.0.0" kind="tag" oid={A} refOid={A} />
        <BranchRow name="v2.0.0" kind="tag" oid={A} refOid={A} />
        <BranchRow name="v3.0.0" kind="tag" oid={A} refOid={A} />
      </>,
    );
    expect(container.querySelector('[data-tag-status="synced"]')).not.toBeNull();
    expect(container.querySelector('[data-tag-status="diverged"]')).not.toBeNull();
    expect(container.querySelector('[data-tag-status="localOnly"]')).not.toBeNull();
  });
});
