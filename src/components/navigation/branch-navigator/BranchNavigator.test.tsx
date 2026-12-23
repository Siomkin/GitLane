import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BranchInfo, CommitNode, RepoGraph, StashEntry } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { MenuKind, NavViewMode, useUi, contextMenuOf, worktreeMenuOf } from "@/store/ui";
import { useNotifications } from "@/store/notifications";
import { BranchNavigator, NavMode } from "./BranchNavigator";
import { BranchNavigatorOverlay } from "./BranchNavigatorOverlay";
import { BranchSidebar, NAV_SIDEBAR_COMPACT_THRESHOLD } from "./BranchSidebar";

const branch = (name: string, kind: BranchInfo["kind"], over: Partial<BranchInfo> = {}): BranchInfo => ({
  name,
  kind,
  target: "c1",
  isHead: false,
  upstream: null,
  remote: null,
  ...over,
});
const tagged: CommitNode = {
  id: "c1",
  shortId: "c1",
  summary: "",
  body: "",
  authorName: "",
  authorEmail: "",
  timestamp: 0,
  parents: [],
  lane: 0,
  row: 0,
  refs: [{ name: "v1.0.0", kind: "tag" }],
};
const graph: RepoGraph = { commits: [tagged], edges: [], laneCount: 1, wipLane: null, head: "c1", truncated: false };
const stash: StashEntry = {
  index: 0,
  message: "On feature: WIP stash",
  oid: "stash-oid",
  timestamp: 0,
  baseOid: "c1",
  baseTimestamp: 0,
  context: [],
};

// A matched label is split across <mark> highlight nodes, so match on full
// textContent and pick the innermost element, then climb to its row div.
const deepestWithText = (text: string) => {
  const all = screen.getAllByText((_, node) => node?.textContent?.trim() === text);
  return all.find((el) => !all.some((o) => o !== el && el.contains(o)))!;
};
const rowFor = (label: string) => deepestWithText(label).closest("div")!;

beforeEach(() => {
  useRepo.setState({
    summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
    graph,
    branches: [branch("main", "local"), branch("feature/search", "local")],
    worktrees: [],
    stashes: [],
    selectedCommit: null,
    selectedCommits: [],
    commitFiles: [],
    revealTarget: null,
  });
  useUi.setState({
    filter: "",
    navOpen: true,
    navPinned: false,
    navFocusSeq: 0,
    navSidebarWidth: 300,
    navViewMode: NavViewMode.Tree,
    collapsedNavGroupsByRepo: {},
    collapsedNavSections: {},
    stackedReview: null,
    pinnedNavRefsByRepo: {},
    createBranchOpen: false,
    createBranchName: null,
    menu: null,
    confirm: null,
    prompt: null,
    removeDetached: null,
  });
  useNotifications.setState({ toasts: [] });
});

describe("BranchNavigator", () => {
  it("renders every branch with no dimming when the search box is empty", () => {
    render(<BranchNavigator />);
    expect(rowFor("main").className).not.toMatch(/opacity-25/);
    expect(screen.getByRole("button", { name: "Collapse feature (1)" })).toBeInTheDocument();
    expect(rowFor("search").className).not.toMatch(/opacity-25/);
    expect(screen.getByRole("button", { name: "Reveal local feature/search" })).toBeInTheDocument();
    expect(screen.queryByText("No matches")).not.toBeInTheDocument();
  });

  it("shows local branch sync badges", () => {
    useRepo.setState({
      branches: [
        branch("main", "local", {
          upstream: "origin/main",
          sync: { status: "ahead", upstream: "origin/main", ahead: 2, behind: 0 },
        }),
      ],
    });

    render(<BranchNavigator />);

    expect(screen.getByText("↑2")).toHaveAttribute("title", "2 commits ahead of origin/main.");
  });

  it("shows only matching rows while searching", () => {
    useUi.setState({ filter: "feature" });
    render(<BranchNavigator />);
    const groupBtn = screen.getByRole("button", { name: "Collapse feature (1)" });
    expect(screen.getByRole("button", { name: "Reveal local feature/search" })).toBeInTheDocument();
    expect(screen.queryByText("main")).not.toBeInTheDocument();
    expect(screen.queryByText("No matches")).not.toBeInTheDocument();
    // The matched fragment of the folder label is highlighted (query is 3+ chars).
    const marks = Array.from(groupBtn.querySelectorAll("mark")).map((m) => m.textContent);
    expect(marks).toEqual(["feature"]);
  });

  it("clears the branch search from the inline reset button", () => {
    useUi.setState({ filter: "feature" });
    render(<BranchNavigator />);

    fireEvent.click(screen.getByRole("button", { name: "Clear branch search" }));

    expect(useUi.getState().filter).toBe("");
    expect(screen.getByText("main")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Collapse feature (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reveal local feature/search" })).toBeInTheDocument();
  });

  it("shows the empty state and hides rows when nothing matches", () => {
    useUi.setState({ filter: "zzz-nope" });
    render(<BranchNavigator />);
    expect(screen.getByText("No ref matches", { exact: false, selector: "p" })).toBeInTheDocument();
    expect(screen.queryByText("main")).not.toBeInTheDocument();
    expect(screen.queryByText("feature/search")).not.toBeInTheDocument();
  });

  it("mounts only a window of rows for a ref-heavy repo", () => {
    // The point of virtualizing: a repo with thousands of refs must not put
    // thousands of rows in the DOM. Opening the navigator on one cost ~1.4s
    // before this (profiling recorded in useNavigatorSections.ts).
    useRepo.setState({
      branches: Array.from({ length: 2000 }, (_, i) => branch(`feature/topic-${i}`, "local")),
    });
    render(<BranchNavigator />);

    const rows = screen.getAllByRole("button", { name: /^(Reveal|Current) local / });
    expect(rows.length).toBeGreaterThan(0);
    // A 392px viewport of 32px rows plus overscan — nowhere near 2000.
    expect(rows.length).toBeLessThan(40);
    // The sidebar still counts every branch, not just the mounted ones.
    expect(screen.getByRole("button", { name: /^Branches/ })).toHaveTextContent("2000");
  });

  it("keeps the scroll extent sized for every row, not just the mounted ones", () => {
    useRepo.setState({
      branches: Array.from({ length: 500 }, (_, i) => branch(`feature/topic-${i}`, "local")),
    });
    const { container } = render(<BranchNavigator />);

    // Spacer heights stand in for the unmounted rows, so the scrollbar behaves
    // as if the whole list were present. The spacers plus the rows actually
    // mounted must account for the full extent: 500 rows at 32px + 1 group row
    // at 30px + a 28px header.
    const scroller = container.querySelector(".overflow-auto")!;
    const spacers = Array.from(scroller.children).filter(
      (el) => el instanceof HTMLElement && el.style.height !== "",
    ) as HTMLElement[];
    const spacerHeight = spacers.reduce((sum, el) => sum + parseFloat(el.style.height), 0);
    const fullExtent = 500 * 32 + 30 + 28;
    // Only the mounted window (~20 rows) is real height; everything else is
    // spacer, so the spacers alone account for the bulk of the list.
    expect(spacerHeight).toBeGreaterThan(fullExtent - 40 * 32);
    expect(spacerHeight).toBeLessThanOrEqual(fullExtent);
  });

  it("names an empty category without doubling its plural", () => {
    // The repo has branches but no tags, so the Tags category is empty while the
    // navigator is not: the copy must read "No tags yet", never "No tagss yet".
    useRepo.setState({ graph: { ...graph, commits: [{ ...tagged, refs: [] }] } });
    render(<BranchNavigator />);

    fireEvent.click(screen.getByRole("button", { name: /^Tags/ }));

    expect(screen.getByText("No tags yet")).toBeInTheDocument();
  });

  it("offers to create a branch named after an unmatched query, prefilled", () => {
    useUi.setState({ filter: "feat/new-thing" });
    render(<BranchNavigator />);

    fireEvent.click(screen.getByRole("button", { name: /Create branch/ }));

    // Hands off to the existing create-branch dialog (branches from HEAD) with
    // the query as the proposed name; the popup closes under it.
    expect(useUi.getState().createBranchOpen).toBe(true);
    expect(useUi.getState().createBranchStart).toBeNull();
    expect(useUi.getState().createBranchName).toBe("feat/new-thing");
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("shows the match count beside the search box while filtering", () => {
    useUi.setState({ filter: "feature" });
    render(<BranchNavigator />);
    expect(screen.getByText("1 match")).toBeInTheDocument();
  });

  it("switches category from the sidebar, clearing the search, and shows that kind only", () => {
    useUi.setState({ filter: "feature" });
    render(<BranchNavigator />);

    fireEvent.click(screen.getByRole("button", { name: /^Tags/ }));

    expect(useUi.getState().filter).toBe("");
    expect(screen.getByText("v1.0.0")).toBeInTheDocument();
    expect(screen.queryByText("main")).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("Filter tags")).toBeInTheDocument();
  });

  it("sorts a pinned branch above unpinned ones with a separator, current first", () => {
    useRepo.setState({
      branches: [
        branch("alpha", "local"),
        branch("main", "local"),
        branch("zulu", "local"),
      ],
    });
    useUi.setState({ pinnedNavRefsByRepo: { "/r": { "local|zulu": true } } });
    render(<BranchNavigator />);

    const rows = screen
      .getAllByRole("button", { name: /^(Current|Reveal) local / })
      .map((el) => el.getAttribute("aria-label"));
    expect(rows).toEqual(["Current local main", "Reveal local zulu", "Reveal local alpha"]);
    expect(screen.getByRole("separator")).toBeInTheDocument();
  });

  it("shows worktrees with their path, flags the open one, and reveals a linked one's tip on click", () => {
    const openWorktree = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({
      worktrees: [
        { name: "r", path: "/r", branch: "main", isMain: true, bare: false, prunable: false, locked: false },
        { name: "r-wt", path: "/work/r-wt", branch: "feature/search", isMain: false, bare: false, prunable: false, locked: false },
      ],
      openWorktree,
    });
    render(<BranchNavigator />);

    // The absolute path is shown as secondary text so sibling worktrees are
    // distinguishable; the open ("current") worktree is flagged.
    expect(screen.getByText("/work/r-wt")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Current worktree main" })).toBeInTheDocument();

    // Left-click reveals the worktree's tip in the graph and closes the nav —
    // the same navigate-and-highlight behaviour as branch rows. It does NOT
    // switch the app to the worktree (that lives on the kebab menu now).
    fireEvent.click(screen.getByRole("button", { name: "Reveal worktree feature/search" }));
    expect(useRepo.getState().revealTarget).toBe("c1");
    expect(openWorktree).not.toHaveBeenCalled();
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("disambiguates codex worktrees that share the repo name as their directory", () => {
    useRepo.setState({
      summary: { path: "/Volumes/Dev/GitLane", workdir: "/Volumes/Dev/GitLane", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      worktrees: [
        { name: "GitLane", path: "/Volumes/Dev/GitLane", branch: "main", isMain: true, bare: false, prunable: false, locked: false },
        { name: "GitLane", path: "/Users/me/.codex/worktrees/1e75/GitLane", branch: null, isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    render(<BranchNavigator />);

    // The detached codex worktree's leaf is "GitLane" (the repo name), so the row
    // falls back to "<parent>/<leaf>" to stay distinguishable; the main keeps its branch.
    expect(screen.getByRole("button", { name: "Reveal worktree 1e75/GitLane" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Current worktree main" })).toBeInTheDocument();
  });

  it("opens the worktree menu from the visible kebab without revealing the row", () => {
    useRepo.setState({
      worktrees: [
        { name: "r", path: "/r", branch: "main", isMain: true, bare: false, prunable: false, locked: false },
        { name: "r-wt", path: "/work/r-wt", branch: "feature/search", isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    render(<BranchNavigator />);

    // The kebab surfaces the same menu as right-click (open / copy path / remove).
    fireEvent.click(screen.getByRole("button", { name: "Worktree actions for feature/search" }));

    // It opens the menu with the row's payload and does NOT also trigger the
    // row's reveal click.
    expect(worktreeMenuOf(useUi.getState())).toMatchObject({
      path: "/work/r-wt",
      name: "feature/search",
      isMain: false,
    });
    expect(useRepo.getState().revealTarget).toBeNull();
    expect(useUi.getState().navOpen).toBe(true);
  });

  it("flags a detached worktree with a badge and no badge on branched ones", () => {
    useRepo.setState({
      worktrees: [
        { name: "r", path: "/r", branch: "main", isMain: true, bare: false, prunable: false, locked: false },
        { name: "r-detached", path: "/work/r-detached", branch: null, head: "abc1234", isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    render(<BranchNavigator />);

    const badges = screen.getAllByTitle("Detached HEAD — no branch checked out");
    expect(badges).toHaveLength(1);
    expect(badges[0]).toHaveTextContent("detached");
    expect(rowFor("r-detached")).toContainElement(badges[0]);
  });

  it("offers the 'Remove detached' sweep only when a removable detached worktree exists", () => {
    useRepo.setState({
      worktrees: [
        { name: "r", path: "/r", branch: "main", isMain: true, bare: false, prunable: false, locked: false },
        { name: "r-wt", path: "/work/r-wt", branch: "feature/search", isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    const { unmount } = render(<BranchNavigator />);
    expect(screen.queryByRole("button", { name: "Remove all detached worktrees" })).not.toBeInTheDocument();
    unmount();

    useRepo.setState({
      worktrees: [
        { name: "r", path: "/r", branch: "main", isMain: true, bare: false, prunable: false, locked: false },
        { name: "a", path: "/work/a", branch: null, isMain: false, bare: false, prunable: false, locked: false },
        { name: "b", path: "/work/b", branch: null, isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    render(<BranchNavigator />);
    expect(screen.getByRole("button", { name: "Remove all detached worktrees" })).toHaveTextContent(
      "Remove detached (2)",
    );
  });

  it("opens the remove-detached dialog with the removable targets and closes the nav", () => {
    useRepo.setState({
      worktrees: [
        { name: "r", path: "/r", branch: "main", isMain: true, bare: false, prunable: false, locked: false },
        { name: "a", path: "/work/a", branch: null, isMain: false, bare: false, prunable: false, locked: false },
        { name: "c", path: "/work/c", branch: null, isMain: false, bare: false, prunable: false, locked: false },
        // A locked detached entry is NOT a bulk target (a force would override
        // git's dirty check) — it's removable one-by-one via the row menu.
        { name: "b", path: "/work/b", branch: null, isMain: false, locked: true, bare: false, prunable: false },
        // A prunable detached entry is NOT a removable target (git prune, not remove).
        { name: "gone", path: "/work/gone", branch: null, isMain: false, prunable: true, bare: false, locked: false },
      ],
    });
    render(<BranchNavigator />);

    fireEvent.click(screen.getByRole("button", { name: "Remove all detached worktrees" }));

    // The sweep hands off to the dedicated progress dialog (no fire-and-forget
    // toast); it carries only the removable targets, and the popup closes under it.
    expect(useUi.getState().removeDetached?.targets.map((t) => t.path)).toEqual(["/work/a", "/work/c"]);
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("clicking a stash reveals it in history without opening its file review", () => {
    useRepo.setState({ stashes: [stash] });
    render(<BranchNavigator />);

    fireEvent.click(rowFor("On feature: WIP stash{0}"));

    expect(useRepo.getState().revealTarget).toBe("stash-oid");
    expect(useRepo.getState().selectedCommit).toBeNull();
    expect(useUi.getState().stackedReview).toBeNull();
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("revealing a stash escapes higher-priority routes so history can consume it", () => {
    // A reveal from the navigator while an inspection view (compare / file
    // history) or another tab is up must route all the way back to the graph
    // — those views outrank the history tab in deriveCenterView, and while one
    // is mounted HistoryWorkspace can't scroll to (and consume) the target.
    useRepo.setState({
      stashes: [stash],
      compare: {
        base: "a",
        head: "b",
        baseLabel: "a",
        headLabel: "b",
        scope: "commit",
        title: "a..b",
        files: [],
        loading: false,
        error: null,
        add: 0,
        del: 0,
        ahead: 0,
        behind: 0,
        pathFilter: "",
        selectedPath: null,
        selectedDiff: null,
        diffLoading: false,
        diffError: null,
      },
    });
    useUi.setState({ leftTab: "pulls" });
    render(<BranchNavigator />);

    fireEvent.click(rowFor("On feature: WIP stash{0}"));

    expect(useRepo.getState().revealTarget).toBe("stash-oid");
    expect(useRepo.getState().compare).toBeNull();
    expect(useUi.getState().leftTab).toBe("history");
  });

  it("groups slashed refs into collapsible folders, collapses single-child chains, and persists fold state per repo/section", () => {
    useRepo.setState({
      branches: [
        branch("main", "local"),
        branch("feature/login", "local"),
        branch("feature/payment", "local"),
        branch("release/v1.2/rc1", "local"),
        branch("release/v1.2/hotfix-i18n", "local"),
      ],
      graph: {
        ...graph,
        commits: [
          {
            ...tagged,
            refs: [
              { name: "feature/v1", kind: "tag" },
              { name: "v2.0.0", kind: "tag" },
            ],
          },
        ],
      },
    });
    const { unmount } = render(<BranchNavigator />);

    // Single-child chain `release/v1.2` collapses into one folder row with leaf count 2.
    expect(screen.getByRole("button", { name: "Collapse release/v1.2 (2)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reveal local release/v1.2/rc1" })).toHaveTextContent("rc1");

    // Collapsing local `feature` hides its leaves without affecting the tag `feature` folder.
    const localFeatureGroup = screen.getByRole("button", { name: "Collapse feature (2)" });
    fireEvent.click(localFeatureGroup);

    expect(useUi.getState().collapsedNavGroupsByRepo).toEqual({ "/r": { "local|feature": true } });
    expect(screen.getByRole("button", { name: "Expand feature (2)" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Reveal local feature/login" })).not.toBeInTheDocument();
    // Tag `feature` folder remains expanded (section-scoped key `tag|feature`).
    expect(screen.getByRole("button", { name: "Collapse feature (1)" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Reveal tag feature/v1" })).toBeInTheDocument();

    // Closing and reopening preserves collapsed state in `/r`.
    unmount();
    render(<BranchNavigator />);
    expect(screen.getByRole("button", { name: "Expand feature (2)" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Reveal local feature/login" })).not.toBeInTheDocument();
  });

  it("keeps hoisted HEAD and pinned slashed refs visible above the separator when their folder collapses", () => {
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "feature/login", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      branches: [
        branch("feature/login", "local", { isHead: true }),
        branch("feature/payment", "local"),
      ],
    });
    render(<BranchNavigator />);

    // Collapsing `feature` hides `feature/payment`, while hoisted `feature/login` stays visible with dimmed prefix.
    fireEvent.click(screen.getByRole("button", { name: "Collapse feature (1)" }));

    const headRow = screen.getByRole("button", { name: "Current local feature/login" });
    expect(headRow).toBeInTheDocument();
    expect(headRow.querySelector("[data-truncate]")?.textContent).toBe("feature/login");
    expect(headRow.querySelector("[data-truncate]")?.firstElementChild?.className).toMatch(/text-neutral-400/);
    expect(screen.getByRole("separator")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reveal local feature/payment" })).not.toBeInTheDocument();

    // Expanding and right-clicking nested leaf targets the full ref name.
    fireEvent.click(screen.getByRole("button", { name: "Expand feature (1)" }));
    const paymentRow = screen.getByRole("button", { name: "Reveal local feature/payment" });
    expect(paymentRow).toHaveTextContent("payment");
    fireEvent.contextMenu(paymentRow);
    expect(contextMenuOf(useUi.getState())).toMatchObject({ branch: "feature/payment", isCurrent: false });
  });

  it("auto-expands collapsed groups during search without mutating saved collapse state and restores on clear", () => {
    useRepo.setState({
      branches: [
        branch("main", "local"),
        branch("hotfix/urgent-fix", "local"),
      ],
    });
    useUi.setState({ collapsedNavGroupsByRepo: { "/r": { "local|hotfix": true } } });
    render(<BranchNavigator />);

    // Initially collapsed.
    expect(screen.getByRole("button", { name: "Expand hotfix (1)" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Reveal local hotfix/urgent-fix" })).not.toBeInTheDocument();

    // Typing a matching query temporarily expands `hotfix` and highlights `urgent` in the leaf.
    const input = screen.getByPlaceholderText("Search all refs");
    fireEvent.change(input, { target: { value: "urgent" } });

    const expandedGroup = screen.getByRole("button", { name: "Collapse hotfix (1)" });
    expect(expandedGroup).toHaveAttribute("aria-expanded", "true");
    const leaf = screen.getByRole("button", { name: "Reveal local hotfix/urgent-fix" });
    expect(Array.from(leaf.querySelectorAll("mark")).map((m) => m.textContent)).toEqual(["urgent"]);
    // Clicking an auto-expanded group during search must not mutate persisted collapse state.
    fireEvent.click(expandedGroup);
    expect(useUi.getState().collapsedNavGroupsByRepo).toEqual({ "/r": { "local|hotfix": true } });

    // Clearing search restores the folder to collapsed.
    fireEvent.click(screen.getByRole("button", { name: "Clear branch search" }));
    expect(screen.getByRole("button", { name: "Expand hotfix (1)" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Reveal local hotfix/urgent-fix" })).not.toBeInTheDocument();
  });

  it("switches immediately between Tree and Flat modes via the inline ViewModeToggle and keyboard arrows", () => {
    render(<BranchNavigator />);

    const radiogroup = screen.getByRole("radiogroup", { name: "List view mode" });
    const treeRadio = screen.getByRole("radio", { name: "Tree view" });
    const flatRadio = screen.getByRole("radio", { name: "Flat list" });

    expect(radiogroup).toContainElement(treeRadio);
    expect(treeRadio).toHaveAttribute("aria-checked", "true");
    expect(treeRadio).toHaveAttribute("tabIndex", "0");
    expect(flatRadio).toHaveAttribute("aria-checked", "false");
    expect(flatRadio).toHaveAttribute("tabIndex", "-1");
    expect(screen.getByRole("button", { name: "Collapse feature (1)" })).toBeInTheDocument();

    // Click switches to Flat mode immediately — folder rows disappear and full ref names render.
    fireEvent.click(flatRadio);
    expect(useUi.getState().navViewMode).toBe(NavViewMode.Flat);
    expect(flatRadio).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("button", { name: "Collapse feature (1)" })).not.toBeInTheDocument();
    expect(screen.getByText("feature/search")).toBeInTheDocument();

    // ArrowLeft switches back to Tree mode via roving keyboard navigation.
    fireEvent.keyDown(flatRadio, { key: "ArrowLeft" });
    expect(useUi.getState().navViewMode).toBe(NavViewMode.Tree);
    expect(treeRadio).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: "Collapse feature (1)" })).toBeInTheDocument();
  });

  it("places a borderless ghost pin button to the left of search that toggles pinning and closes the overlay", () => {
    render(<BranchNavigator mode={NavMode.Overlay} />);

    const pinBtn = screen.getByRole("button", { name: "Pin sidebar" });
    const searchInput = screen.getByPlaceholderText("Search all refs");

    // Pin button immediately precedes search input in document order.
    expect(Boolean(pinBtn.compareDocumentPosition(searchInput) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(pinBtn).toHaveAttribute("aria-pressed", "false");
    expect(pinBtn).toHaveAttribute("title", "Pin branch sidebar");
    expect(pinBtn.className).toContain("border-0");
    expect(pinBtn.className).toContain("bg-transparent");

    fireEvent.click(pinBtn);
    expect(useUi.getState().navPinned).toBe(true);
    expect(useUi.getState().navOpen).toBe(false);

    const unpinBtn = screen.getByRole("button", { name: "Unpin sidebar" });
    expect(unpinBtn).toHaveAttribute("aria-pressed", "true");
    expect(unpinBtn).toHaveAttribute("title", "Unpin branch sidebar");
    // Stays visually quiet in pinned state: no accent wash or bright background highlight.
    expect(unpinBtn.className).toContain("border-0");
    expect(unpinBtn.className).toContain("bg-transparent");
    expect(unpinBtn.className).not.toContain("bg-[var(--accent");

    fireEvent.click(unpinBtn);
    expect(useUi.getState().navPinned).toBe(false);
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("does not auto-focus search on docked mount and focuses + selects when navFocusSeq increments", () => {
    useUi.setState({ navPinned: true, navOpen: false, navFocusSeq: 0, filter: "feat" });
    render(<BranchNavigator mode={NavMode.Docked} />);

    const input = screen.getByPlaceholderText("Search all refs") as HTMLInputElement;
    expect(document.activeElement).not.toBe(input);

    const selectSpy = vi.spyOn(input, "select");
    act(() => {
      useUi.getState().focusNavSearch();
    });

    expect(document.activeElement).toBe(input);
    expect(selectSpy).toHaveBeenCalledTimes(1);
  });

  it("does not replay an already-bumped navFocusSeq when remounting docked mode", () => {
    useUi.setState({ navPinned: true, navOpen: false, navFocusSeq: 3, filter: "feat" });
    const { unmount } = render(<BranchNavigator mode={NavMode.Docked} />);

    const firstInput = screen.getByPlaceholderText("Search all refs");
    expect(document.activeElement).not.toBe(firstInput);

    // Unmount and remount (e.g. switching to Pull Requests and back to History):
    // the prior focus sequence must not replay and steal focus from the graph.
    unmount();
    render(<BranchNavigator mode={NavMode.Docked} />);
    const remountedInput = screen.getByPlaceholderText("Search all refs") as HTMLInputElement;
    expect(document.activeElement).not.toBe(remountedInput);

    // A fresh focusNavSearch() request after remount focuses and selects the input.
    const selectSpy = vi.spyOn(remountedInput, "select");
    act(() => {
      useUi.getState().focusNavSearch();
    });
    expect(document.activeElement).toBe(remountedInput);
    expect(selectSpy).toHaveBeenCalledTimes(1);
  });

  it("auto-focuses search on mount in overlay mode", () => {
    render(<BranchNavigator mode={NavMode.Overlay} />);
    const input = screen.getByPlaceholderText("Search all refs");
    expect(document.activeElement).toBe(input);
  });
});

describe("BranchSidebar", () => {
  it("renders a docked aside with a 37px compact icon rail below 440px and expands to 152px at 440px+", () => {
    useUi.setState({ navPinned: true, navOpen: false, navSidebarWidth: 300 });
    const { container, rerender } = render(<BranchSidebar />);

    const aside = screen.getByRole("complementary", { name: "Branch sidebar" });
    expect(aside.className).toContain("rounded-xl");

    // Compact icon rail below threshold: 37px width, accessible name + count tooltips.
    const allCat = screen.getByRole("button", { name: "All (3)" });
    const tagsCat = screen.getByRole("button", { name: "Tags (1)" });
    expect(allCat).toHaveAttribute("title", "All (3)");
    expect(allCat).toHaveAttribute("aria-pressed", "true");
    expect(tagsCat).toHaveAttribute("title", "Tags (1)");
    expect(allCat.parentElement?.className).toContain("w-[37px]");
    expect(container.querySelector(".pl-\\[5px\\]")).not.toBeNull();

    // Clicking a compact rail button switches category and clears search.
    act(() => {
      useUi.setState({ filter: "feature" });
    });
    fireEvent.click(tagsCat);
    expect(useUi.getState().filter).toBe("");
    expect(screen.getByText("v1.0.0")).toBeInTheDocument();

    // Expanding to >= 440px restores the full 152px labeled category sidebar.
    act(() => {
      useUi.setState({ navSidebarWidth: NAV_SIDEBAR_COMPACT_THRESHOLD });
    });
    rerender(<BranchSidebar />);
    const expandedTags = screen.getByRole("button", { name: /^Tags/ });
    expect(expandedTags).toHaveTextContent("Tags");
    expect(expandedTags).toHaveTextContent("1");
    expect(expandedTags.parentElement?.className).toContain("w-[152px]");
  });

  it("switches to the compact icon rail when ResizeObserver reports a narrow rendered width even if navSidebarWidth is 520", () => {
    const OriginalResizeObserver = globalThis.ResizeObserver;
    const observers: { cb: ResizeObserverCallback; targets: Element[] }[] = [];
    class MockResizeObserver {
      private readonly entry: { cb: ResizeObserverCallback; targets: Element[] };
      constructor(cb: ResizeObserverCallback) {
        this.entry = { cb, targets: [] };
        observers.push(this.entry);
      }
      observe(target: Element) {
        this.entry.targets.push(target);
      }
      unobserve() {}
      disconnect() {}
    }

    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    try {
      useUi.setState({ navPinned: true, navOpen: false, navSidebarWidth: 520 });
      render(<BranchSidebar />);

      // Initially falls back to saved 520px -> full 152px labeled rail.
      expect(screen.getByRole("button", { name: /^Tags/ }).parentElement?.className).toContain("w-[152px]");

      const aside = screen.getByRole("complementary", { name: "Branch sidebar" });
      const asideObserver = observers.find((o) => o.targets.includes(aside));
      expect(asideObserver).toBeDefined();

      // Narrow viewport clamps the rendered aside to 360px -> switches to 37px icon rail.
      act(() => {
        asideObserver!.cb(
          [{ target: aside, contentRect: { width: 360 } } as unknown as ResizeObserverEntry],
          {} as ResizeObserver,
        );
      });
      const compactTags = screen.getByRole("button", { name: "Tags (1)" });
      expect(compactTags).toHaveAttribute("title", "Tags (1)");
      expect(compactTags.parentElement?.className).toContain("w-[37px]");

      // Widening back to 460px restores the 152px labeled rail.
      act(() => {
        asideObserver!.cb(
          [{ target: aside, contentRect: { width: 460 } } as unknown as ResizeObserverEntry],
          {} as ResizeObserver,
        );
      });
      expect(screen.getByRole("button", { name: /^Tags/ }).parentElement?.className).toContain("w-[152px]");
    } finally {
      globalThis.ResizeObserver = OriginalResizeObserver;
    }
  });

  it("stays open when selecting a nested branch leaf, worktree, or stash while pinned", () => {
    useRepo.setState({
      worktrees: [
        { name: "r", path: "/r", branch: "main", isMain: true, bare: false, prunable: false, locked: false },
        { name: "r-wt", path: "/work/r-wt", branch: "feature/search", isMain: false, bare: false, prunable: false, locked: false },
      ],
      stashes: [stash],
    });
    useUi.setState({ navPinned: true, navOpen: false });
    render(<BranchSidebar />);

    fireEvent.click(screen.getByRole("button", { name: "Reveal local feature/search" }));
    expect(useRepo.getState().revealTarget).toBe("c1");
    expect(useUi.getState().navPinned).toBe(true);
    expect(screen.getByRole("complementary", { name: "Branch sidebar" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reveal worktree feature/search" }));
    expect(useUi.getState().navPinned).toBe(true);

    fireEvent.click(rowFor("On feature: WIP stash{0}"));
    expect(useRepo.getState().revealTarget).toBe("stash-oid");
    expect(useUi.getState().navPinned).toBe(true);
    expect(screen.getByRole("complementary", { name: "Branch sidebar" })).toBeInTheDocument();
  });
});

describe("BranchNavigator collapsible top-level sections", () => {
  it("collapses a long Tags section via click while preserving its count and moving Stashes up", () => {
    const tagRefs = [
      ...Array.from({ length: 18 }, (_, i) => ({ name: `v1.0.${i}`, kind: "tag" as const })),
      { name: "prod/2026-04", kind: "tag" as const },
      { name: "prod/2026-03", kind: "tag" as const },
    ];
    useRepo.setState({
      branches: [branch("main", "local", { isHead: true })],
      graph: { ...graph, commits: [{ ...tagged, refs: tagRefs }] },
      stashes: [
        { ...stash, index: 0, oid: "s0", message: "WIP stash 0" },
        { ...stash, index: 1, oid: "s1", message: "WIP stash 1" },
        { ...stash, index: 2, oid: "s2", message: "WIP stash 2" },
      ],
    });

    render(<BranchNavigator />);

    const tagsHeader = screen.getByRole("button", { name: "Collapse Tags (20)" });
    expect(tagsHeader).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Collapse prod (2)" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Reveal tag / }).length).toBeGreaterThan(0);

    // Collapsing Tags hides all tag rows and tag prefix folders while keeping the header + count of 20.
    fireEvent.click(tagsHeader);
    expect(useUi.getState().collapsedNavSections).toEqual({ tags: true });

    const collapsedHeader = screen.getByRole("button", { name: "Expand Tags (20)" });
    expect(collapsedHeader).toHaveAttribute("aria-expanded", "false");
    expect(collapsedHeader).toHaveTextContent("20");
    expect(screen.queryByRole("button", { name: /^Reveal tag / })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Collapse prod (2)" })).not.toBeInTheDocument();

    // Stashes below moves up into the visible window immediately without scrolling past 20 tags.
    expect(screen.getByRole("button", { name: "Collapse Stashes (3)" })).toBeInTheDocument();
    expect(screen.getByText("WIP stash 0")).toBeInTheDocument();

    // Expanding restores the tag rows.
    fireEvent.click(collapsedHeader);
    expect(useUi.getState().collapsedNavSections).toEqual({});
    expect(screen.getByRole("button", { name: "Collapse Tags (20)" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Collapse prod (2)" })).toBeInTheDocument();
  });

  it("toggles section collapse via Enter and Space keyboard activation", async () => {
    const user = userEvent.setup();
    render(<BranchNavigator />);

    const tagsHeader = screen.getByRole("button", { name: "Collapse Tags (1)" });
    tagsHeader.focus();
    expect(tagsHeader).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(useUi.getState().collapsedNavSections).toEqual({ tags: true });
    expect(screen.queryByRole("button", { name: "Reveal tag v1.0.0" })).not.toBeInTheDocument();

    const expandHeader = screen.getByRole("button", { name: "Expand Tags (1)" });
    expect(expandHeader).toHaveAttribute("aria-expanded", "false");
    expandHeader.focus();

    await user.keyboard(" ");
    expect(useUi.getState().collapsedNavSections).toEqual({});
    expect(screen.getByRole("button", { name: "Collapse Tags (1)" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Reveal tag v1.0.0" })).toBeInTheDocument();
  });

  it("keeps the Worktrees 'Remove detached' header action independent of section collapse, including in narrow docked mode", () => {
    useRepo.setState({
      branches: [branch("main", "local", { isHead: true })],
      worktrees: [
        { name: "r", path: "/r", branch: "main", head: "c1", isMain: true, bare: false, prunable: false, locked: false },
        { name: "detached-1", path: "/wt/d1", branch: null, head: "c1", isMain: false, bare: false, prunable: false, locked: false },
      ],
    });

    render(<BranchNavigator mode={NavMode.Docked} compact />);

    const worktreesToggle = screen.getByRole("button", { name: "Collapse Worktrees (2)" });
    const removeDetachedBtn = screen.getByRole("button", { name: "Remove all detached worktrees" });

    // Sibling buttons — never nested; toggle truncates while action stays shrink-0.
    expect(worktreesToggle.contains(removeDetachedBtn)).toBe(false);
    expect(removeDetachedBtn.contains(worktreesToggle)).toBe(false);
    expect(worktreesToggle.className).toContain("min-w-0");
    expect(worktreesToggle.className).toContain("flex-1");
    expect(removeDetachedBtn.className).toContain("shrink-0");

    fireEvent.click(removeDetachedBtn);
    expect(useUi.getState().removeDetached?.targets).toHaveLength(1);
    expect(useUi.getState().collapsedNavSections).toEqual({});
    expect(worktreesToggle).toHaveAttribute("aria-expanded", "true");
  });

  it("temporarily expands collapsed sections during search with disabled toggle and restores on clear", () => {
    useRepo.setState({
      branches: [branch("main", "local", { isHead: true })],
      graph: { ...graph, commits: [{ ...tagged, refs: [{ name: "v2.10.0", kind: "tag" }] }] },
    });
    useUi.setState({ collapsedNavSections: { tags: true } });

    render(<BranchNavigator />);
    expect(screen.getByRole("button", { name: "Expand Tags (1)" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("v2.10.0")).not.toBeInTheDocument();

    // Typing a query temporarily expands Tags to show the match and disables the toggle.
    const search = screen.getByPlaceholderText("Search all refs");
    fireEvent.change(search, { target: { value: "v2.10" } });
    const expandedDuringSearch = screen.getByRole("button", { name: "Tags (1)" });
    expect(expandedDuringSearch).toBeDisabled();
    expect(expandedDuringSearch).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Reveal tag v2.10.0" })).toBeInTheDocument();

    // Clicking the disabled header while searching must not mutate persisted collapse state.
    fireEvent.click(expandedDuringSearch);
    expect(useUi.getState().collapsedNavSections).toEqual({ tags: true });

    // Clearing the search re-enables the toggle and restores the persisted collapsed state.
    fireEvent.click(screen.getByRole("button", { name: "Clear branch search" }));
    const restoredHeader = screen.getByRole("button", { name: "Expand Tags (1)" });
    expect(restoredHeader).toBeEnabled();
    expect(restoredHeader).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Reveal tag v2.10.0" })).not.toBeInTheDocument();
  });

  it("leaves dedicated category tabs unaffected when a section is collapsed in All", () => {
    useUi.setState({ collapsedNavSections: { tags: true } });
    render(<BranchNavigator />);

    expect(screen.queryByText("v1.0.0")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Tags/ }));
    expect(screen.getByText("v1.0.0")).toBeInTheDocument();
  });
});

describe("BranchNavigator remote entry points", () => {
  const origin = { name: "origin", fetchUrl: "https://github.com/org/repo.git", pushUrl: "", isDefault: true };
  const originRefs = ["origin/main", "origin/feature/a", "origin/feature/b"].map((name) =>
    branch(name, "remote", { remote: "origin" }),
  );
  const expectAddForm = () =>
    expect(useUi.getState()).toMatchObject({
      navOpen: false,
      repoSettingsOpen: true,
      repoSettingsSection: "remotes",
      repoSettingsRemotesIntent: { kind: "add" },
    });
  const openRemotesTab = () => fireEvent.click(screen.getByRole("button", { name: /^Remotes/ }));

  beforeEach(() => {
    useUi.setState({ repoSettingsOpen: false, repoSettingsRemotesIntent: null });
    useRepo.setState({ remotes: [origin], branches: [branch("main", "local"), ...originRefs] });
  });

  it("opens the remote menu on the remote's root folder only", () => {
    render(<BranchNavigator />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "Collapse feature (2)" }));
    expect(useUi.getState().menu).toBeNull();

    fireEvent.contextMenu(screen.getByRole("button", { name: "Collapse origin (3)" }));
    expect(useUi.getState().menu).toMatchObject({ kind: MenuKind.Remote, state: { remote: "origin" } });
  });

  it("opens no menu for a folder whose remote is not configured", () => {
    useRepo.setState({ remotes: [] });
    render(<BranchNavigator />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "Collapse origin (3)" }));
    expect(useUi.getState().menu).toBeNull();
  });

  it("adds a remote from the All header without collapsing the section", () => {
    render(<BranchNavigator />);
    fireEvent.click(screen.getByRole("button", { name: "Add remote…" }));
    expectAddForm();
    expect(screen.getByRole("button", { name: "Collapse origin (3)" })).toBeInTheDocument();
  });

  it("adds a remote from the top of the Remotes tab", () => {
    render(<BranchNavigator />);
    openRemotesTab();
    fireEvent.click(screen.getByRole("button", { name: "Add remote…" }));
    expectAddForm();
  });

  it("adds a remote from the empty Remotes tab of a repository with no refs at all", () => {
    useRepo.setState({ remotes: [], branches: [], graph: { ...graph, commits: [] } });
    render(<BranchNavigator />);
    openRemotesTab();
    expect(screen.getByText("No remotes yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add remote…" }));
    expectAddForm();
  });
});

describe("BranchNavigatorOverlay", () => {
  it("leaves Escape to Repository settings while that window is open", () => {
    render(<BranchNavigatorOverlay />);
    act(() => useUi.setState({ navOpen: true, repoSettingsOpen: true }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().navOpen).toBe(true);
    act(() => useUi.setState({ repoSettingsOpen: false }));
  });

  it("renders nothing when navOpen is false and a full-height left overlay when true", () => {
    useUi.setState({ navOpen: false });
    const { container, rerender } = render(<BranchNavigatorOverlay />);
    expect(container.firstChild).toBeNull();

    act(() => {
      useUi.setState({ navOpen: true });
    });
    rerender(<BranchNavigatorOverlay />);

    const overlay = container.querySelector("[data-nav-overlay]") as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.className).toContain("absolute");
    expect(overlay.className).toContain("top-0");
    expect(overlay.className).toContain("bottom-2.5");
    expect(overlay.className).toContain("left-2.5");
    expect(overlay.className).toContain("w-[520px]");
    expect(overlay.className).toContain("z-30");
  });

  it("dismisses on outside mousedown and Escape, but ignores inside clicks and [data-nav-trigger]", () => {
    render(
      <div>
        <button type="button" data-nav-trigger="" onClick={() => useUi.getState().toggleNav()}>
          <span>Branch trigger</span>
        </button>
        <div data-testid="outside">Outside graph</div>
        <BranchNavigatorOverlay />
      </div>,
    );

    // Clicking inside the overlay keeps it open.
    fireEvent.mouseDown(screen.getByPlaceholderText("Search all refs"));
    expect(useUi.getState().navOpen).toBe(true);

    // Pressing the ActionBar trigger (even on a child span) must NOT close on mousedown,
    // so the subsequent click toggles cleanly from open -> closed without reopening.
    const triggerSpan = screen.getByText("Branch trigger");
    fireEvent.mouseDown(triggerSpan);
    expect(useUi.getState().navOpen).toBe(true);
    fireEvent.click(triggerSpan);
    expect(useUi.getState().navOpen).toBe(false);

    // Reopen and verify outside mousedown dismisses.
    act(() => {
      useUi.setState({ navOpen: true });
    });
    fireEvent.mouseDown(screen.getByTestId("outside"));
    expect(useUi.getState().navOpen).toBe(false);

    // Reopen and verify Escape dismisses.
    act(() => {
      useUi.setState({ navOpen: true });
    });
    fireEvent.keyDown(document, { key: "Escape", keyCode: 229 }); // cancels an IME composition
    expect(useUi.getState().navOpen).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("suspends dismissal while a navigator context menu or blocking dialog is open", () => {
    render(
      <div>
        <div data-testid="outside">Outside</div>
        <BranchNavigatorOverlay />
      </div>,
    );

    act(() => {
      useUi.setState({
        navOpen: true,
        menu: { kind: MenuKind.Context, state: { x: 0, y: 0, branch: "main", isCurrent: true } },
      });
    });

    fireEvent.mouseDown(screen.getByTestId("outside"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().navOpen).toBe(true);

    act(() => {
      useUi.setState({ menu: null, createBranchOpen: true });
    });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().navOpen).toBe(true);
  });

  it("exposes a manual tag status refresh control on All and Tags views without collapsing the section", () => {
    const refreshRemoteTags = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({
      remotes: [
        {
          name: "origin",
          fetchUrl: "https://example.com/org/repo.git",
          pushUrl: "https://example.com/org/repo.git",
          isDefault: true,
        },
      ],
      refreshRemoteTags,
    });
    useUi.setState({ collapsedNavSections: {} });
    render(<BranchNavigator />);

    const refreshBtn = screen.getByRole("button", {
      name: "Refresh remote tag status on origin",
    });
    fireEvent.click(refreshBtn);
    expect(refreshRemoteTags).toHaveBeenCalledWith({ force: true });
    // Section stays expanded (refresh button is independent of collapse toggle).
    expect(useUi.getState().collapsedNavSections.tags).toBeUndefined();

    // Switching to dedicated Tags category also exposes the refresh control.
    fireEvent.click(screen.getByRole("button", { name: /^Tags/ }));
    const tabRefreshBtn = screen.getByRole("button", {
      name: "Refresh remote tag status on origin",
    });
    fireEvent.click(tabRefreshBtn);
    expect(refreshRemoteTags).toHaveBeenCalledTimes(2);
  });
});
