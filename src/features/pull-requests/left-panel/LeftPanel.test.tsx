import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ForgeKind } from "@/lib/api";
import { applyLocale } from "@/lib/i18n";
import type { PrDetail, PrAuthor } from "@/lib/prs";
import { useAccounts } from "@/store/accounts";
import { usePulls } from "@/store/pulls";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import * as prState from "@/features/pull-requests/prState";
import { LeftPanel } from "./LeftPanel";

const author: PrAuthor = { name: "Alex", login: "alex", initials: "AL" };

function pr(over: Partial<PrDetail> = {}): PrDetail {
  return {
    num: 24,
    state: "open",
    draft: false,
    title: "GL-34 checks",
    branch: "GL-34-pr-check-status-ui",
    base: "develop",
    author,
    age: "1h",
    add: 10,
    del: 2,
    changedFiles: 0,
    files: [],
    comments: 0,
    body: "",
    url: "https://github.com/Siomkin/GitLane/pull/24",
    commentList: [],
    mergeable: "",
    reviewers: [],
    assignees: [],
    labels: [],
    milestone: null,
    commits: [],
    participants: [author],
    ...over,
  };
}

beforeEach(() => {
  useUi.setState({ prFilter: "open", prSelected: null });
  useRepo.setState({
    summary: {
      path: "/repo",
      headBranch: "develop",
    } as unknown as ReturnType<typeof useRepo.getState>["summary"],
    forge: null,
  });
  usePulls.setState({
    pullRequests: [],
    prsLoading: false,
    prError: null,
    prErrorKind: null,
    prErrorCode: null,
    prsFetchedAt: Date.now(),
    loadPullRequests: vi.fn().mockResolvedValue(undefined),
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  await applyLocale("en");
});

describe("LeftPanel pull request list", () => {
  it("shows draft PRs in the open list with a Draft state label", () => {
    usePulls.setState({
      pullRequests: [
        pr({ num: 24, draft: true, title: "Draft check status UI" }),
        pr({ num: 22, title: "Ready review layout" }),
      ],
    });

    render(<LeftPanel />);

    expect(screen.getByText("Draft check status UI")).toBeInTheDocument();
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.getByText("Ready review layout")).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
  });

  it("keeps the updated timestamp moving without another PR fetch", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    usePulls.setState({ prsFetchedAt: Date.now() });

    render(<LeftPanel />);

    expect(screen.getByText("Updated 0s ago")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getByText("Updated 3s ago")).toBeInTheDocument();
    expect(usePulls.getState().loadPullRequests).toHaveBeenCalledTimes(1);
  });

  it("does not rerender pull request rows when the timestamp ticks", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    usePulls.setState({
      pullRequests: [pr()],
      prsFetchedAt: Date.now(),
    });
    const stateViewSpy = vi.spyOn(prState, "stateView");

    render(<LeftPanel />);

    expect(stateViewSpy).toHaveBeenCalledTimes(1);
    stateViewSpy.mockClear();

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByText("Updated 1s ago")).toBeInTheDocument();
    expect(stateViewSpy).not.toHaveBeenCalled();
  });

  it("updates pull request chrome live when switching to zh-CN while keeping PR titles verbatim", async () => {
    usePulls.setState({
      pullRequests: [pr({ num: 24, draft: true, title: "Draft check status UI" })],
    });

    render(<LeftPanel />);
    expect(screen.getByRole("button", { name: "New PR" })).toBeInTheDocument();
    expect(screen.getByText("Draft")).toBeInTheDocument();

    await act(async () => {
      await applyLocale("zh-CN");
    });

    expect(screen.getByRole("button", { name: "新建 PR" })).toBeInTheDocument();
    expect(screen.getByText("草稿")).toBeInTheDocument();
    expect(screen.getByText("Draft check status UI")).toBeInTheDocument();
  });

  it("offers Update token and Switch account actions when a GitHub keychain token fails", () => {
    const openAccountsSettings = vi.fn();
    const openRepoSettings = vi.fn();
    useUi.setState({ openAccountsSettings, openRepoSettings });
    useRepo.setState({
      forge: {
        hasRemote: true,
        kind: ForgeKind.GitHub,
        forge: "GitHub",
        host: "github.com",
        webUrl: "https://github.com/org/repo",
      },
      remotes: [
        {
          name: "origin",
          fetchUrl: "https://github.com/org/repo.git",
          pushUrl: "https://github.com/org/repo.git",
          isDefault: true,
        },
      ],
    });
    useAccounts.setState({
      repoAccountRef: null,
      providerTokens: {
        "github.com\u0000alice": {
          provider: "github",
          credentialHost: "github.com",
          accountId: "alice",
          login: "alice",
          savedAt: 1,
        },
      },
    });
    usePulls.setState({
      prError: "GitLane's saved keychain token for @alice on github.com does not allow pull requests.",
      prErrorKind: "auth",
      prErrorCode: "notAuthenticated",
    });

    render(<LeftPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Update token" }));
    expect(openAccountsSettings).toHaveBeenCalledWith("github", "authFailure", undefined, {
      host: "github.com",
      username: "alice",
    });

    fireEvent.click(screen.getByRole("button", { name: "Switch account" }));
    expect(openRepoSettings).toHaveBeenCalledWith("remotes");
  });

  it("shows only Switch account (not Update token) on permissionDenied auth errors", () => {
    useRepo.setState({
      forge: {
        hasRemote: true,
        kind: ForgeKind.GitHub,
        forge: "GitHub",
        host: "github.com",
        webUrl: "https://github.com/org/repo",
      },
      remotes: [
        {
          name: "origin",
          fetchUrl: "https://github.com/org/repo.git",
          pushUrl: "https://github.com/org/repo.git",
          isDefault: true,
        },
      ],
    });
    useAccounts.setState({
      repoAccountRef: null,
      providerTokens: {
        "github.com\u0000alice": {
          provider: "github",
          credentialHost: "github.com",
          accountId: "alice",
          login: "alice",
          savedAt: 1,
        },
      },
    });
    usePulls.setState({
      prError: "Permission denied for list pull requests.",
      prErrorKind: "auth",
      prErrorCode: "permissionDenied",
    });

    render(<LeftPanel />);

    expect(screen.queryByRole("button", { name: "Update token" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch account" })).toBeInTheDocument();
  });

  it("hides keychain-token actions for non-auth errors even when a GitHub keychain token is active", () => {
    useRepo.setState({
      forge: {
        hasRemote: true,
        kind: ForgeKind.GitHub,
        forge: "GitHub",
        host: "github.com",
        webUrl: "https://github.com/org/repo",
      },
      remotes: [
        {
          name: "origin",
          fetchUrl: "https://github.com/org/repo.git",
          pushUrl: "https://github.com/org/repo.git",
          isDefault: true,
        },
      ],
    });
    useAccounts.setState({
      repoAccountRef: null,
      providerTokens: {
        "github.com\u0000alice": {
          provider: "github",
          credentialHost: "github.com",
          accountId: "alice",
          login: "alice",
          savedAt: 1,
        },
      },
    });
    usePulls.setState({ prError: "Rate limit reached. Try again later.", prErrorKind: "network" });

    render(<LeftPanel />);

    expect(screen.getByText("Rate limit reached. Try again later.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update token" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch account" })).not.toBeInTheDocument();
  });

  it("offers Add token and Configure remote for Gitea missing-token auth errors, and Update token when a token is stored", () => {
    const openAccountsSettings = vi.fn();
    const openRepoSettings = vi.fn();
    useUi.setState({ openAccountsSettings, openRepoSettings });
    useRepo.setState({
      forge: {
        hasRemote: true,
        kind: ForgeKind.Gitea,
        forge: "Gitea",
        host: "git.example.com:3000",
        webUrl: "https://git.example.com:3000/alice/acme-api",
      },
      remotes: [
        {
          name: "origin",
          fetchUrl: "https://git.example.com:3000/alice/acme-api.git",
          pushUrl: "https://git.example.com:3000/alice/acme-api.git",
          isDefault: true,
          forgeOverride: "gitea",
        },
      ],
    });
    useAccounts.setState({ repoAccountRef: null, providerTokens: {} });
    usePulls.setState({
      prError: "No Gitea token configured for git.example.com:3000.",
      prErrorKind: "auth",
      prErrorCode: "notAuthenticated",
    });

    const { rerender } = render(<LeftPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Add token" }));
    expect(openAccountsSettings).toHaveBeenCalledWith("gitea", "authFailure", undefined, {
      host: "git.example.com:3000",
    });
    fireEvent.click(screen.getByRole("button", { name: "Configure remote" }));
    expect(openRepoSettings).toHaveBeenCalledWith("remotes");

    useAccounts.setState({
      providerTokens: {
        "git.example.com:3000\u0000alice": {
          provider: "gitea",
          credentialHost: "git.example.com:3000",
          accountId: "tok-1",
          login: "alice",
          savedAt: 1,
        },
      },
    });
    rerender(<LeftPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Update token" }));
    expect(openAccountsSettings).toHaveBeenLastCalledWith("gitea", "authFailure", undefined, {
      host: "git.example.com:3000",
      username: "alice",
    });

    // Ambiguous 403 permission errors on Gitea/Forgejo still keep Update token visible.
    usePulls.setState({
      prError: "Permission denied to list pull requests on git.example.com:3000.",
      prErrorKind: "auth",
      prErrorCode: "permissionDenied",
    });
    rerender(<LeftPanel />);
    expect(screen.getByRole("button", { name: "Update token" })).toBeInTheDocument();
  });

  it("offers Configure remote when PR loading hits unsupportedForge", () => {
    const openRepoSettings = vi.fn();
    useUi.setState({ openRepoSettings });
    useRepo.setState({
      forge: {
        hasRemote: true,
        kind: null,
        forge: null,
        host: "git.example.com:3000",
        webUrl: "https://git.example.com:3000/alice/acme-api",
      },
    });
    usePulls.setState({
      prError: "git.example.com:3000 isn't recognized as a supported forge.",
      prErrorKind: "forge",
      prErrorCode: "unsupportedForge",
    });

    render(<LeftPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Configure remote" }));
    expect(openRepoSettings).toHaveBeenCalledWith("remotes");
  });
});
