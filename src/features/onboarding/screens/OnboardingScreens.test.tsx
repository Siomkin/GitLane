import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { detectRemoteUrl } from "@/lib/remotes/remotes";
import type { OnboardingApi } from "@/features/onboarding/flows/useOnboarding";
import { CloneProgress } from "./CloneProgress";
import { InitForm } from "./InitForm";
import { OnboardingSuccess } from "./OnboardingSuccess";
import { CloneForm } from "./clone-form/CloneForm";
import { OnboardingError } from "./error/OnboardingError";

function makeOnboardingApi(over: Record<string, unknown> = {}): OnboardingApi {
  const url = "https://github.com/octocat/hello-world.git";
  return {
    screen: "clone",
    goHome: vi.fn(),
    recents: [],
    goClone: vi.fn(),
    goInit: vi.fn(),
    openLocal: vi.fn(),
    openRemote: vi.fn(),
    openRecent: vi.fn(),
    clearRecents: vi.fn(),
    removeRecent: vi.fn(),
    enterResult: vi.fn(),
    revealResult: vi.fn(),
    result: { name: "hello-world", branch: "main", path: "/work/hello-world" },
    initParent: "/work",
    initName: "my-repo",
    initBranch: "main",
    initReadme: true,
    initGitignore: "Node",
    initError: null,
    initBusy: false,
    canInit: true,
    browseInitParent: vi.fn(),
    setInitName: vi.fn(),
    setInitBranch: vi.fn(),
    toggleReadme: vi.fn(),
    setInitGitignore: vi.fn(),
    startInit: vi.fn(),
    cloneForm: {
      url,
      changeUrl: vi.fn(),
      validated: { state: "valid", repo: "hello-world" },
      remoteInfo: detectRemoteUrl(url),
      parent: "/work",
      folder: "hello-world",
      setFolder: vi.fn(),
      browseParent: vi.fn(),
      canClone: true,
      start: vi.fn(),
      accounts: [{ id: "acc-1", login: "octocat", forge: "GitHub", provider: "github", host: "github.com" }],
      accountId: null,
      setAccountId: vi.fn(),
      username: "",
      setUsername: vi.fn(),
      authPlan: { method: "system", login: null },
      authStatus: "Using system credentials",
    },
    cloneRun: {
      progress: { pct: 45, stage: "Receiving objects" },
      cancel: vi.fn(),
    },
    cloneRecovery: {
      error: {
        kind: "auth",
        fail: true,
        recoverable: true,
        title: "Authentication failed",
        message: "Git could not authenticate with github.com.",
        cmd: "git clone https://github.com/octocat/hello-world.git",
        retryLabel: "Retry clone",
      },
      retry: vi.fn(),
      switchTransport: vi.fn(),
    },
    ...over,
  } as unknown as OnboardingApi;
}

describe("onboarding screens", () => {
  it("renders CloneProgress, InitForm, OnboardingSuccess, CloneForm, and OnboardingError", () => {
    const ob = makeOnboardingApi();

    const { rerender } = render(<CloneProgress ob={ob} />);
    expect(screen.getByText("45%")).toBeInTheDocument();

    rerender(<InitForm ob={ob} />);
    expect(screen.getByDisplayValue("my-repo")).toBeInTheDocument();

    rerender(<OnboardingSuccess ob={{ ...ob, screen: "empty" }} />);
    expect(screen.getByText("hello-world")).toBeInTheDocument();

    rerender(<OnboardingSuccess ob={{ ...ob, screen: "opened" }} />);
    expect(screen.getByText("Start working")).toBeInTheDocument();

    rerender(<CloneForm ob={ob} />);
    fireEvent.click(screen.getByRole("button", { name: /Add credentials/i }));
    expect(screen.getByPlaceholderText(/username/i)).toBeInTheDocument();

    rerender(<OnboardingError ob={ob} />);
    expect(screen.getByText("Authentication failed")).toBeInTheDocument();
  });
});
