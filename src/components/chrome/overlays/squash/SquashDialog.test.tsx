import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { useNotifications } from "@/store/notifications";
import { useRepo } from "@/store/repo";
import type { SquashOutcome } from "@/store/repo/types/writeActions";
import { useUi, type SquashRequest } from "@/store/ui";
import { DONE_CLOSE_MS } from "@/components/chrome/overlays/progress";
import { SquashDialog } from "./SquashDialog";

const realSquashSelection = useRepo.getState().squashSelection;

function controllable() {
  let resolve!: (outcome: SquashOutcome) => void;
  let reject!: (error: unknown) => void;
  const spy = vi.fn(
    () =>
      new Promise<SquashOutcome>((res, rej) => {
        resolve = res;
        reject = rej;
      }),
  );
  return {
    spy,
    resolve: (message: string, refreshed = true) => resolve({ message, refreshed }),
    reject: (error: unknown) => reject(error),
  };
}

const statuses = () =>
  Array.from(document.querySelectorAll("[data-status]")).map((el) => el.getAttribute("data-status"));

const open = (overrides: Partial<SquashRequest> = {}) =>
  useUi.setState({
    squash: {
      shas: ["c1abcdef", "c2abcdef"],
      defaultMessage: "feat: first\n\nfeat: second",
      atTip: true,
      ...overrides,
    },
  });

beforeEach(() => {
  useUi.setState({ squash: null, squashRunning: false });
  useNotifications.setState({ toasts: [] });
  useRepo.setState({
    summary: { path: "/work/repo" } as never,
    squashSelection: realSquashSelection,
  });
});

describe("SquashDialog", () => {
  it("stays open while squashing at tip, ticks the checklist, and closes itself on success", async () => {
    const run = controllable();
    useRepo.setState({ squashSelection: run.spy as never });
    open();
    render(<SquashDialog />);

    const textarea = screen.getByRole("textbox");
    expect(textarea).toHaveValue("feat: first\n\nfeat: second");
    fireEvent.change(textarea, { target: { value: "  feat: combined  " } });
    fireEvent.click(screen.getByRole("button", { name: "Squash" }));

    expect(run.spy).toHaveBeenCalledWith(
      ["c1abcdef", "c2abcdef"],
      "feat: combined",
      undefined,
      expect.any(Function),
    );
    expect(useUi.getState().squash).not.toBeNull();
    expect(useUi.getState().squashRunning).toBe(true);
    expect(screen.getByText("Squashing 2 commits")).toBeInTheDocument();
    expect(screen.getByText(/commit hooks run/i)).toBeInTheDocument();
    await waitFor(() => expect(statuses()).toEqual(["active", "pending"]));

    const onSquashed = (run.spy.mock.calls[0] as unknown[])[3] as () => void;
    onSquashed();
    await waitFor(() => expect(statuses()).toEqual(["done", "active"]));

    run.resolve("Squashed 2 commits");
    await screen.findByText("Squashed 2 commits");
    expect(statuses()).toEqual(["done", "done"]);
    expect(useUi.getState().squashRunning).toBe(false);
    await waitFor(() => expect(useUi.getState().squash).toBeNull(), { timeout: DONE_CLOSE_MS + 1000 });
    expect(useNotifications.getState().toasts).toEqual([]);
  });

  it("shows rewrite / sibling-branch copy and passes the pinned target", async () => {
    const run = controllable();
    useRepo.setState({ squashSelection: run.spy as never });
    open({
      atTip: false,
      target: { branch: "feature", oid: "c1abcdef", repoPath: "/work/repo" },
    });
    render(<SquashDialog />);

    expect(screen.getByText("Squash 2 commits on feature")).toBeInTheDocument();
    expect(screen.getByText(/Commit hooks do not run/)).toBeInTheDocument();

    // The Enter that confirms an IME conversion must not submit.
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", metaKey: true, keyCode: 229 });
    expect(run.spy).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", metaKey: true });
    expect(run.spy).toHaveBeenCalledWith(
      ["c1abcdef", "c2abcdef"],
      "feat: first\n\nfeat: second",
      { branch: "feature", oid: "c1abcdef", repoPath: "/work/repo" },
      expect.any(Function),
    );
    expect(screen.getByText("Squashing 2 commits on feature")).toBeInTheDocument();
    expect(screen.queryByText(/commit hooks run/i)).not.toBeInTheDocument();

    run.resolve("Squashed 2 commits");
    await screen.findByText("Squashed 2 commits");
  });

  it("surfaces hook or git failures inline on the failed step", async () => {
    const run = controllable();
    useRepo.setState({ squashSelection: run.spy as never });
    open();
    render(<SquashDialog />);

    fireEvent.click(screen.getByRole("button", { name: "Squash" }));
    run.reject({ kind: "hookRejected", hook: "pre-commit", message: "lint failed", detail: "lint failed" });

    await screen.findByText("Couldn’t squash commits");
    expect(statuses()).toEqual(["failed", "pending"]);
    expect(screen.getByText(/lint failed/)).toBeInTheDocument();
    expect(useUi.getState().squashRunning).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(useUi.getState().squash).toBeNull();
  });

  it("keeps running when closed mid-run, toasts failures, and blocks a racing second squash", async () => {
    const run = controllable();
    useRepo.setState({ squashSelection: run.spy as never });
    open();
    const first = render(<SquashDialog />);

    fireEvent.click(screen.getByRole("button", { name: "Squash" }));
    expect(useUi.getState().squashRunning).toBe(true);

    // Dismissing mid-run closes the dialog while the squash keeps going.
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(useUi.getState().squash).toBeNull();
    first.unmount();

    // Reopening while the first squash is still in flight disables submit.
    open();
    render(<SquashDialog />);
    expect(screen.getByRole("button", { name: "Squash" })).toBeDisabled();
    expect(screen.getByText(/Another squash is still finishing/)).toBeInTheDocument();

    // When the background squash fails, it surfaces as an error toast.
    run.reject(new Error("pre-commit hook failed"));
    await waitFor(() => expect(useUi.getState().squashRunning).toBe(false));
    expect(useNotifications.getState().toasts.some((t) => t.kind === "error")).toBe(true);
  });

  it("distinguishes a succeeded squash from a failed or deferred graph refresh", async () => {
    const run = controllable();
    useRepo.setState({ squashSelection: run.spy as never });
    open();
    render(<SquashDialog />);

    fireEvent.click(screen.getByRole("button", { name: "Squash" }));
    const onSquashed = (run.spy.mock.calls[0] as unknown[])[3] as () => void;
    onSquashed();
    await waitFor(() => expect(statuses()).toEqual(["done", "active"]));

    run.resolve("Squashed 2 commits", false);
    await screen.findByText("Commits squashed, but the repository couldn’t fully refresh");
    expect(statuses()).toEqual(["done", "failed"]);
    expect(screen.getByText(/repository didn’t fully refresh yet/i)).toBeInTheDocument();
    expect(useUi.getState().squashRunning).toBe(false);
    expect(useUi.getState().squash).not.toBeNull();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("toasts an error when graph refresh fails after the dialog was closed mid-run", async () => {
    const run = controllable();
    useRepo.setState({ squashSelection: run.spy as never });
    open();
    const view = render(<SquashDialog />);

    fireEvent.click(screen.getByRole("button", { name: "Squash" }));
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    view.unmount();

    run.resolve("Squashed 2 commits", false);
    await waitFor(() => expect(useUi.getState().squashRunning).toBe(false));
    expect(
      useNotifications.getState().toasts.some(
        (t) =>
          t.kind === "error" &&
          /repository didn’t fully refresh yet/i.test(`${t.title} ${t.body ?? ""}`),
      ),
    ).toBe(true);
  });
});
