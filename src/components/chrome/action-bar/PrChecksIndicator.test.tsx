import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrCheck } from "@/lib/api";
import { usePulls } from "@/store/pulls";
import { openExternalUrl } from "@/lib/openExternal";
import { PrChecksIndicator } from "./PrChecksIndicator";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn(() => true) }));

const PR = { num: 7, url: "https://example.com/org/repo/pull/7" };
const loadPrChecks = vi.fn(() => Promise.resolve());
const initial = usePulls.getState();

const setChecks = (states: PrCheck["state"][]) =>
  usePulls.setState((s) => ({
    prResources: {
      ...s.prResources,
      checks: {
        ...s.prResources.checks,
        errors: {},
        data: { 7: states.map((state, i) => ({ name: `check-${i}`, state })) },
      },
    },
  }));

const show = (onOpenChecks = vi.fn()) =>
  render(<PrChecksIndicator pr={PR} onOpen={vi.fn()} onOpenChecks={onOpenChecks} />);

beforeEach(() => {
  loadPrChecks.mockClear();
  usePulls.setState({ ...initial, loadPrChecks }, true);
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, "hidden", { value: false, configurable: true });
});

describe("PrChecksIndicator", () => {
  it("says why there is no result, and still opens the Checks tab", async () => {
    const onOpenChecks = vi.fn();
    show(onOpenChecks);
    fireEvent.click(screen.getByRole("button", { name: "Checks: Loading checks…" }));

    act(() =>
      usePulls.setState((s) => ({
        prResources: {
          ...s.prResources,
          checks: { ...s.prResources.checks, errors: { 7: "token has no access" } },
        },
      })),
    );
    expect(await screen.findByText("Couldn't load checks")).toBeInTheDocument();
    expect(screen.getByText("token has no access")).toBeInTheDocument();

    act(() => setChecks([]));
    expect(screen.queryByText("token has no access")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("No checks to show"));
    expect(onOpenChecks).toHaveBeenCalledOnce();
  });

  it("turns grey, keeps the last counts and says why when a later refresh fails", async () => {
    setChecks(["pass"]);
    const { container } = show();
    expect(container.querySelector(".text-emerald-500")).toBeInTheDocument();
    act(() =>
      usePulls.setState((s) => ({
        prResources: { ...s.prResources, checks: { ...s.prResources.checks, errors: { 7: "offline" } } },
      })),
    );
    expect(container.querySelector(".text-emerald-500")).not.toBeInTheDocument();
    expect(container.querySelector(".text-neutral-400")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Checks: All checks have passed · Couldn't load checks" }),
    );
    expect(await screen.findByText("passed")).toBeInTheDocument();
    expect(screen.getByText("Couldn't load checks")).toBeInTheDocument();
    expect(screen.getByText("offline")).toBeInTheDocument();
  });

  it("fades only while checks are running", () => {
    setChecks(["pending", "pass"]);
    const { container } = show();
    expect(container.querySelector(".animate-pulse")).toBeInTheDocument();
    act(() => setChecks(["pass", "pass"]));
    expect(container.querySelector(".animate-pulse")).not.toBeInTheDocument();
  });

  it("opens the pull request on its forge", async () => {
    setChecks(["pass"]);
    show();
    fireEvent.click(screen.getByRole("button", { name: /^Checks:/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Open on GitHub" }));
    expect(openExternalUrl).toHaveBeenCalledWith(PR.url, expect.any(Function));
  });

  it("names the status and lists only the counts that apply", async () => {
    setChecks(["pass", "pass", "skipped"]);
    const onOpenChecks = vi.fn();
    show(onOpenChecks);

    fireEvent.click(screen.getByRole("button", { name: "Checks: All checks have passed" }));
    expect(await screen.findByText("passed")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("skipped")).toBeInTheDocument();
    expect(screen.queryByText("failed")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Open checks"));
    expect(onOpenChecks).toHaveBeenCalledOnce();
  });

  it("loads again after a list refresh and every minute while the window is visible", () => {
    vi.useFakeTimers();
    const { unmount } = show();
    expect(loadPrChecks).toHaveBeenCalledTimes(1);

    act(() => usePulls.setState({ prsFetchedAt: 1 }));
    expect(loadPrChecks).toHaveBeenCalledTimes(2);

    act(() => void vi.advanceTimersByTime(60_000));
    expect(loadPrChecks).toHaveBeenLastCalledWith(7, true);
    expect(loadPrChecks).toHaveBeenCalledTimes(3);

    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    act(() => void vi.advanceTimersByTime(60_000));
    unmount();
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    act(() => void vi.advanceTimersByTime(60_000));
    expect(loadPrChecks).toHaveBeenCalledTimes(3);
  });
});
