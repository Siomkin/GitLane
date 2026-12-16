// Finding: the Commits tab must render the count badge + every commit row from
// GitHub, fall back when author metadata is missing, copy the full SHA, and show
// an intentional empty state — without disturbing the other tabs. The detail is
// seeded into the store directly; loadPrDetail no-ops because the repo summary is
// null in tests, so no IPC is involved.
import { seedCommits, seedPrResource } from "@/test/prResources";
import { PR_RESOURCE } from "@/store/pullsResource";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PrAuthor, PrCommitView, PrDetail } from "@/lib/prs";
import { ForgeKind } from "@/lib/api";
import { usePulls } from "@/store/pulls";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { PullRequestDetail } from "./PullRequestDetail";

const { openUrl } = vi.hoisted(() => ({ openUrl: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));
// Render as if inside the Tauri webview so external links route through the
// opener plugin (the helper falls back to window.open in a plain browser).
vi.mock("@/lib/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/platform")>()),
  isTauri: true,
}));

const author: PrAuthor = { name: "Alex Smith", login: "alexsmith", initials: "AS" };

const commit = (over: Partial<PrCommitView> = {}): PrCommitView => ({
  oid: "9f2c1ab4e7d05c1182a6f0b3d4e8a91c77b25e30",
  shortOid: "9f2c1ab",
  headline: "feat: add the thing",
  age: "2h",
  author,
  hasAuthor: true,
  url: "https://github.com/x/y/commit/9f2c1ab4e7d05c1182a6f0b3d4e8a91c77b25e30",
  verified: false,
  ...over,
});

function makePr(over: Partial<PrDetail> = {}): PrDetail {
  return {
    num: 42,
    state: "open",
    draft: false,
    title: "feat: thing",
    branch: "feat/thing",
    base: "develop",
    author,
    age: "2h",
    add: 1,
    del: 0,
    changedFiles: 0,
    files: [],
    comments: 0,
    body: "",
    url: "https://github.com/x/y/pull/42",
    commentList: [],
    mergeable: "MERGEABLE",
    reviewers: [],
    assignees: [],
    labels: [],
    milestone: null,
    commits: [commit()],
    participants: [author],
    ...over,
  };
}

function seed(pr: PrDetail) {
  usePulls.setState({ pullRequests: [pr] });
  seedPrResource(PR_RESOURCE.Detail, { data: { [pr.num]: pr } });
  useUi.setState({ prSelected: pr.num, prFilter: "all", prTab: "commits" });
}

beforeEach(() => {
  usePulls.setState({ pullRequests: [] });
  seedPrResource(PR_RESOURCE.Detail, { data: {}, errors: {} });
  seedCommits({}, {});
  seedPrResource(PR_RESOURCE.Commits, { errors: {} });
  useUi.setState({ prSelected: null, prTab: "info" });
  useRepo.setState({ forge: null });
});

describe("Commits tab", () => {
  it("shows the commit count badge and a row per commit", () => {
    const commits = [
      commit({ oid: "aaaaaaa1111", shortOid: "aaaaaa1", headline: "first commit" }),
      commit({ oid: "bbbbbbb2222", shortOid: "bbbbbb2", headline: "second commit" }),
    ];
    seed(makePr({ commits }));
    render(<PullRequestDetail />);

    // Tab label + count, and both commit subjects with their short SHAs.
    expect(screen.getByText("Commits")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("first commit")).toBeInTheDocument();
    expect(screen.getByText("second commit")).toBeInTheDocument();
    expect(screen.getByText("aaaaaa1")).toBeInTheDocument();
    expect(screen.getByText("bbbbbb2")).toBeInTheDocument();
  });

  it("shows a Verified badge only for GitHub-verified commits", () => {
    seed(
      makePr({
        commits: [
          commit({ oid: "v1", shortOid: "v1", headline: "signed commit", verified: true }),
          commit({ oid: "u1", shortOid: "u1", headline: "unsigned commit", verified: false }),
        ],
      }),
    );
    render(<PullRequestDetail />);
    // Exactly one badge — the signed commit.
    expect(screen.getAllByText("Verified")).toHaveLength(1);
    expect(screen.getByTitle("Signature verified by GitHub")).toBeInTheDocument();
  });

  it("attributes verified commit signatures to the active forge", () => {
    useRepo.setState({
      forge: {
        hasRemote: true,
        kind: ForgeKind.Gitea,
        forge: "Gitea",
        host: "git.example.com:3000",
        webUrl: "https://git.example.com:3000/alice/repo",
      },
    });
    seed(
      makePr({
        commits: [commit({ oid: "v1", shortOid: "v1", headline: "signed commit", verified: true })],
      }),
    );
    render(<PullRequestDetail />);
    expect(screen.getByTitle("Signature verified by Gitea")).toBeInTheDocument();
  });

  it("warns when the backend commit page cap omitted later commits", () => {
    seed(makePr({ commits: [commit()] }));
    seedCommits({}, { 42: true });

    render(<PullRequestDetail />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Showing the first 1 commit — some commits were not loaded.",
    );
  });

  it("renders a fallback when GitHub returns no author", () => {
    seed(
      makePr({
        commits: [
          commit({
            hasAuthor: false,
            author: { name: "Unknown author", login: "", initials: "?" },
          }),
        ],
      }),
    );
    render(<PullRequestDetail />);
    expect(screen.getByText("Unknown author")).toBeInTheDocument();
  });

  it("copies the full SHA when the SHA pill is clicked", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const original = navigator.clipboard;
    Object.assign(navigator, { clipboard: { writeText } });
    try {
      seed(makePr());
      render(<PullRequestDetail />);

      await userEvent.click(screen.getByTitle(/Copy full SHA/));
      expect(writeText).toHaveBeenCalledWith("9f2c1ab4e7d05c1182a6f0b3d4e8a91c77b25e30");
    } finally {
      Object.assign(navigator, { clipboard: original });
    }
  });

  it("shows an intentional empty state once the full load confirmed there are no commits", () => {
    seed(makePr({ commits: [] }));
    seedCommits({ 42: true });
    render(<PullRequestDetail />);
    expect(screen.getByText("No commits on this pull request.")).toBeInTheDocument();
  });

  it("shows a spinner (not the empty state) while an empty fast-path list is still loading", () => {
    seed(makePr({ commits: [] }));
    render(<PullRequestDetail />);
    expect(screen.getByText("Loading commits…")).toBeInTheDocument();
    expect(screen.queryByText("No commits on this pull request.")).not.toBeInTheDocument();
  });

  it("opens the commit on GitHub from the row's link", async () => {
    seed(makePr());
    render(<PullRequestDetail />);
    await userEvent.click(screen.getByLabelText("Open commit on GitHub"));
    expect(openUrl).toHaveBeenCalledWith(
      "https://github.com/x/y/commit/9f2c1ab4e7d05c1182a6f0b3d4e8a91c77b25e30",
    );
  });

  it("opens the commit on Codebase for an Origin repo", async () => {
    useRepo.setState({
      forge: {
        hasRemote: true,
        kind: ForgeKind.CursorOrigin,
        forge: "Cursor Origin",
        host: "origin.cursor.com",
        webUrl: "https://cursor.com/codebase/siomkin/lattice",
      },
    });
    const url = "https://cursor.com/codebase/siomkin/lattice/commit/9f2c1ab4e7d05c1182a6f0b3d4e8a91c77b25e30";
    seed(makePr({ commits: [commit({ url })] }));
    render(<PullRequestDetail />);
    await userEvent.click(screen.getByLabelText("Open commit on Codebase"));
    expect(openUrl).toHaveBeenCalledWith(url);
    expect(screen.queryByLabelText("Open commit on GitHub")).not.toBeInTheDocument();
  });

  it("omits the GitHub link when no commit url could be derived", () => {
    seed(makePr({ commits: [commit({ url: "" })] }));
    render(<PullRequestDetail />);
    expect(screen.queryByLabelText("Open commit on GitHub")).not.toBeInTheDocument();
  });
});

// The full-list load is supplementary: the capped fast-path list still renders,
// so a failure gets a quiet notice + retry — not a blocking error — unless
// there's no list at all to fall back on (GL-165).
describe("Commits tab load failures (GL-165)", () => {
  const realLoadPrCommits = usePulls.getState().loadPrCommits;

  beforeEach(() => {
    usePulls.setState({ loadPrCommits: realLoadPrCommits });
    seedPrResource(PR_RESOURCE.Commits, { errors: {} });
  });

  it("shows a quiet notice above the capped list and retries with force", async () => {
    const loadPrCommits = vi.fn().mockResolvedValue(undefined);
    seed(makePr({ commits: [commit({ headline: "capped row" })] }));
    usePulls.setState({ loadPrCommits });
    seedPrResource(PR_RESOURCE.Commits, { errors: { 42: "GraphQL blew up" } });
    render(<PullRequestDetail />);

    // The list still renders under the notice.
    expect(screen.getByText(/Couldn't load the full commit list/)).toBeInTheDocument();
    expect(screen.getByText("capped row")).toBeInTheDocument();

    loadPrCommits.mockClear(); // drop the mount effect's call
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(loadPrCommits).toHaveBeenCalledWith(42, true);
  });

  it("falls back to the blocking error state when there is no list to show", async () => {
    const loadPrCommits = vi.fn().mockResolvedValue(undefined);
    seed(makePr({ commits: [] }));
    usePulls.setState({ loadPrCommits });
    seedPrResource(PR_RESOURCE.Commits, { errors: { 42: "GraphQL blew up" } });
    render(<PullRequestDetail />);

    expect(screen.getByText("GraphQL blew up")).toBeInTheDocument();
    expect(screen.queryByText("No commits on this pull request.")).not.toBeInTheDocument();

    loadPrCommits.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(loadPrCommits).toHaveBeenCalledWith(42, true);
  });

  it("shows no notice when the full list loaded cleanly", () => {
    seed(makePr());
    render(<PullRequestDetail />);
    expect(screen.queryByText(/Couldn't load the full commit list/)).not.toBeInTheDocument();
  });
});
