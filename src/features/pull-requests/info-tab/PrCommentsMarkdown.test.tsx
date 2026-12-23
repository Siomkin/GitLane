import { seedPrResource, seedThreads } from "@/test/prResources";
import { PR_RESOURCE } from "@/store/pullsResource";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PrAuthor, PrDetail } from "@/lib/prs";
import type { ReviewThread } from "@/lib/api";
import { usePulls } from "@/store/pulls";
import { useRepo } from "@/store/repo";
import { PrConversation } from "./PrConversation";
import { ReviewThreads } from "./review-threads/ReviewThreads";

const { openUrl } = vi.hoisted(() => ({ openUrl: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));

const author: PrAuthor = { name: "Alex", login: "alex", initials: "AL" };
const defaultResolveThread = usePulls.getState().resolveThread;

const htmlComment = `<details>
<summary>Maintainer changes</summary>
<p>Rendered <strong>comment</strong> body.</p>
</details>
<script>alert("x")</script>`;

const makePr = (over: Partial<PrDetail> = {}): PrDetail => ({
  num: 21,
  state: "merged",
  draft: false,
  title: "Render comments",
  branch: "dependabot/npm",
  base: "develop",
  author,
  age: "1h",
  add: 1,
  del: 1,
  changedFiles: 0,
  files: [],
  comments: 1,
  body: "",
  url: "https://github.com/x/y/pull/21",
  commentList: [],
  mergeable: "",
  reviewers: [],
  assignees: [],
  labels: [],
  milestone: null,
  commits: [],
  participants: [author],
  ...over,
});

// Load the lazy Markdown chunk up front: on a busy CI machine its first import
// can take longer than the async queries wait.
beforeAll(async () => {
  await import("@/components/ui/MarkdownRenderer");
});

beforeEach(() => {
  openUrl.mockClear();
  useRepo.setState({
    summary: {
      path: "/repo",
      workdir: "/repo",
      headBranch: "main",
      headOid: "abc",
      detached: false,
      unborn: false,
      isWorktree: false,
    },
    forge: null,
  });
  usePulls.setState({ prsFetchedAt: 0, prPendingActions: [], loadPrThreads: vi.fn().mockResolvedValue(undefined), resolveThread: defaultResolveThread });
  seedThreads({}, {});
  seedPrResource(PR_RESOURCE.Threads, { errors: {} });
});

describe("PR comment markdown", () => {
  it("renders discussion comment HTML through the shared Markdown renderer", async () => {
    const pr = makePr({
      commentList: [
        {
          author,
          age: "now",
          createdAt: "2026-07-11T00:00:00Z",
          body: htmlComment,
        },
      ],
    });

    const { container } = render(<PrConversation pr={pr} />);

    // Wiring only — the sanitizing / badge contracts are MarkdownRenderer.test.tsx's.
    await screen.findByText("Maintainer changes");
    expect(container.querySelector("details")).toBeInTheDocument();
    expect(container.textContent).not.toContain("<details>");
  });

  it("renders existing review-thread replies without a text editor", async () => {
    const pr = makePr({ state: "open" });
    const thread: ReviewThread = {
      id: "thread-1",
      path: "package.json",
      line: 12,
      isResolved: false,
      isOutdated: false,
      commentsTruncated: false,
      diffHunk: null,
      comments: [
        {
          author: { name: "dependabot[bot]", login: "dependabot[bot]" },
          body: htmlComment,
          createdAt: new Date().toISOString(),
        },
      ],
    };
    seedThreads({ [pr.num]: [thread] });

    const { container } = render(<ReviewThreads pr={pr} />);

    await screen.findByText("Maintainer changes");
    expect(container.querySelector("details")).toBeInTheDocument();
    expect(container.textContent).not.toContain("<summary>");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows the anchored diff snippet when the thread has a hunk", () => {
    const pr = makePr({ state: "open" });
    seedThreads({
      [pr.num]: [
        {
          ...thread("thread-hunk", "look here"),
          diffHunk: ["@@ -12,3 +12,4 @@", " keep", "-old", "+new"].join("\n"),
        },
      ],
    });

    render(<ReviewThreads pr={pr} />);

    const snippet = screen.getByTestId("thread-diff-snippet");
    expect(snippet).toHaveTextContent("@@ -12,3 +12,4 @@");
    expect(snippet).toHaveTextContent("keep");
    expect(snippet).toHaveTextContent("old");
    expect(snippet).toHaveTextContent("new");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("omits the snippet when the thread has no hunk", async () => {
    const pr = makePr({ state: "open" });
    seedThreads({ [pr.num]: [thread("thread-1", "no hunk")] });

    render(<ReviewThreads pr={pr} />);

    expect(await screen.findByText("no hunk")).toBeInTheDocument();
    expect(screen.queryByTestId("thread-diff-snippet")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("notes when a thread's comments were truncated by the fetch cap", () => {
    const pr = makePr({ state: "open" });
    const thread: ReviewThread = {
      id: "thread-trunc",
      path: "src/big.ts",
      line: 5,
      isResolved: false,
      isOutdated: false,
      commentsTruncated: true,
      diffHunk: null,
      comments: [
        { author: { name: "Alex", login: "alex" }, body: "first", createdAt: new Date().toISOString() },
      ],
    };
    seedThreads({ [pr.num]: [thread] });

    render(<ReviewThreads pr={pr} />);

    expect(screen.getByText(/more comments than shown here/i)).toBeInTheDocument();
  });

  it("warns when the backend review-thread page cap omitted later threads", () => {
    const pr = makePr({ state: "open" });
    const thread: ReviewThread = {
      id: "thread-page-cap",
      path: "src/big.ts",
      line: 5,
      isResolved: false,
      isOutdated: false,
      commentsTruncated: false,
      diffHunk: null,
      comments: [],
    };
    seedThreads({ [pr.num]: [thread] }, { [pr.num]: true });

    render(<ReviewThreads pr={pr} />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Showing the first 1 review thread — some threads were not loaded.",
    );
  });

  it("does not show the truncation note for a complete thread", () => {
    const pr = makePr({ state: "open" });
    const thread: ReviewThread = {
      id: "thread-full",
      path: "src/small.ts",
      line: 1,
      isResolved: false,
      isOutdated: false,
      commentsTruncated: false,
      diffHunk: null,
      comments: [
        { author: { name: "Alex", login: "alex" }, body: "only one", createdAt: new Date().toISOString() },
      ],
    };
    seedThreads({ [pr.num]: [thread] });

    render(<ReviewThreads pr={pr} />);

    expect(screen.queryByText(/more comments than shown here/i)).not.toBeInTheDocument();
  });

  it("marks outdated review threads even when GitHub no longer returns a current line", () => {
    const pr = makePr({ state: "open" });
    seedThreads({
        [pr.num]: [
          {
            id: "thread-outdated",
            path: "src/store/pulls.ts",
            line: null,
            isResolved: false,
            isOutdated: true,
            commentsTruncated: false,
            diffHunk: null,
            comments: [
              {
                author: { name: "reviewer", login: "reviewer" },
                body: "stale comment",
                createdAt: new Date().toISOString(),
              },
            ],
          },
        ],
      });

    render(<ReviewThreads pr={pr} />);

    expect(screen.getByText("Original line")).toBeInTheDocument();
    expect(screen.getByText("Outdated")).toBeInTheDocument();
  });

  it("resets the resolved-thread filter when the PR changes", async () => {
    const first = makePr({ num: 21, state: "open" });
    const second = makePr({ num: 22, state: "open" });
    const resolved = { ...thread("resolved", "resolved comment"), isResolved: true };
    seedThreads({ [first.num]: [resolved], [second.num]: [resolved] });
    const view = render(<ReviewThreads key={first.num} pr={first} />);

    await userEvent.click(screen.getByText("Show resolved (1)"));
    expect(screen.getByText("resolved comment")).toBeInTheDocument();

    view.rerender(<ReviewThreads key={second.num} pr={second} />);
    expect(screen.queryByText("resolved comment")).not.toBeInTheDocument();
    expect(screen.getByText("Show resolved (1)")).toBeInTheDocument();
  });

  it("keeps resolve pending state scoped to the clicked thread", async () => {
    const user = userEvent.setup();
    const pr = makePr({ state: "open" });
    let finishResolve!: (value: string) => void;
    const slowResolve = new Promise<string>((resolve) => {
      finishResolve = resolve;
    });
    const resolveThread = vi.fn().mockReturnValue(slowResolve);
    usePulls.setState({ resolveThread, prPendingActions: [] });
    seedThreads({
        [pr.num]: [
          thread("thread-a", "first"),
          thread("thread-b", "second"),
        ],
      });

    render(<ReviewThreads pr={pr} />);
    const buttons = screen.getAllByRole("button", { name: "Resolve conversation" });

    await user.click(buttons[0]);

    expect(buttons[0]).toBeDisabled();
    expect(buttons[1]).not.toBeDisabled();
    expect(resolveThread).toHaveBeenCalledWith(pr.num, pr.url, "thread-a", true);

    finishResolve("ok");
    await waitFor(() => expect(buttons[0]).not.toBeDisabled());
  });
});

const thread = (id: string, body: string): ReviewThread => ({
  id,
  path: "src/store/pulls.ts",
  line: 1,
  isResolved: false,
  isOutdated: false,
  commentsTruncated: false,
  diffHunk: null,
  comments: [
    {
      author: { name: "reviewer", login: "reviewer" },
      body,
      createdAt: new Date().toISOString(),
    },
  ],
});

describe("review-thread author badge", () => {
  it("badges the PR author's login-only thread comment even when the author has a display name", () => {
    const pr = makePr({ state: "open", author: { name: "Jane Doe", login: "jdoe", initials: "JD" } });
    seedThreads({
      [pr.num]: [
        {
          ...thread("thread-author", "my reply"),
          comments: [
            // GitHub's thread query returns only `author{login}`.
            { author: { name: "", login: "jdoe" }, body: "my reply", createdAt: new Date().toISOString() },
            { author: { name: "", login: "reviewer" }, body: "a review", createdAt: new Date().toISOString() },
          ],
        },
      ],
    });

    render(<ReviewThreads pr={pr} />);

    expect(screen.getAllByText("Author")).toHaveLength(1);
    expect(screen.getByText("jdoe").parentElement).toHaveTextContent("Author");
  });

  it("does not badge another login that shares the author's display name", () => {
    const pr = makePr({ state: "open", author: { name: "Jane Doe", login: "jdoe", initials: "JD" } });
    seedThreads({
      [pr.num]: [
        {
          ...thread("thread-namesake", "same name"),
          comments: [
            { author: { name: "Jane Doe", login: "jane-other" }, body: "same name", createdAt: new Date().toISOString() },
          ],
        },
      ],
    });

    render(<ReviewThreads pr={pr} />);

    expect(screen.getByText("Jane Doe").parentElement).not.toHaveTextContent("Author");
    expect(screen.queryByText("Author")).not.toBeInTheDocument();
  });
});
