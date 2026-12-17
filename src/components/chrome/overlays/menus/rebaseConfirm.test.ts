import { describe, expect, it, vi } from "vitest";
import { resolveText } from "@/lib/i18n";
import type { ConfirmRequest } from "@/store/ui";
import { confirmRebase } from "./rebaseConfirm";

describe("confirmRebase", () => {
  it("names the owning worktree and omits the checkout step when worktreeName is provided", () => {
    const requestConfirm = vi.fn<(req: ConfirmRequest) => void>();
    const proceed = vi.fn();

    confirmRebase({
      source: "feature",
      onto: "latest",
      needsCheckout: true,
      worktreeName: "wt-feature",
      requestConfirm,
      proceed,
    });

    expect(requestConfirm).toHaveBeenCalledTimes(1);
    const req = requestConfirm.mock.calls[0]![0];
    expect(req.icon).toBe("worktree");
    expect(resolveText(req.confirmLabel!)).toBe("Rebase");
    expect(req.facts?.map((f) => ({ label: resolveText(f.label), value: f.value, kind: f.kind }))).toEqual([
      { label: "In worktree", value: "wt-feature", kind: "worktree" },
      { label: "Replay commits from", value: "feature", kind: "ref" },
      { label: "Onto", value: "latest", kind: "ref" },
    ]);
  });

  it("uses the worktree icon and commit chip for detached worktrees without worktreeName", () => {
    const requestConfirm = vi.fn<(req: ConfirmRequest) => void>();
    confirmRebase({
      source: "HEAD (deadbee)",
      sourceKind: "commit",
      onto: "latest",
      needsCheckout: true,
      isWorktree: true,
      requestConfirm,
      proceed: vi.fn(),
    });

    const req = requestConfirm.mock.calls[0]![0];
    expect(req.icon).toBe("worktree");
    expect(resolveText(req.confirmLabel!)).toBe("Rebase");
    expect(req.facts?.map((f) => ({ label: resolveText(f.label), value: f.value, kind: f.kind }))).toEqual([
      { label: "Replay commits from", value: "HEAD (deadbee)", kind: "commit" },
      { label: "Onto", value: "latest", kind: "ref" },
    ]);
  });

  it("includes the checkout step when needsCheckout is true without worktreeName", () => {
    const requestConfirm = vi.fn<(req: ConfirmRequest) => void>();
    confirmRebase({
      source: "feature",
      onto: "main",
      needsCheckout: true,
      requestConfirm,
      proceed: vi.fn(),
    });

    const req = requestConfirm.mock.calls[0]![0];
    expect(req.icon).toBe("branch");
    expect(resolveText(req.confirmLabel!)).toBe("Check out and rebase");
    expect(req.facts?.map((f) => resolveText(f.label))).toEqual([
      "1. Check out",
      "2. Replay its commits onto",
    ]);
  });
});
