// GL-296: the removal confirm's wording. Pure — the
// menus' own tests cover the probe/await wiring.
import { describe, it, expect } from "vitest";
import { resolveText } from "@/lib/i18n";
import {
  buildRemoveWorktreeConfirm,
  hasUncommittedWork,
  type RemoveWorktreeSubject,
} from "./removeWorktreeConfirm";

const subject = (over: Partial<RemoveWorktreeSubject> = {}): RemoveWorktreeSubject => ({
  name: "repo-feat",
  path: "/work/repo-feat",
  branch: "feat",
  head: null,
  locked: false,
  dirty: { modified: 0, untracked: 0, ignored: 0 },
  ...over,
});

describe("buildRemoveWorktreeConfirm", () => {
  it("warns about a stranded commit instead of promising the commits are kept", () => {
    const confirm = buildRemoveWorktreeConfirm(
      subject({ branch: null, head: "abc1234def567890000000000000000000000fff" }),
    );
    expect(confirm.warnings.map(resolveText).join(" ")).toContain("abc1234");
    expect(confirm.warnings.map(resolveText).join(" ")).toContain("may become unreachable");
    expect(confirm.details.map(resolveText).join(" ")).not.toContain("kept");
  });

  it("warns when the worktree holds uncommitted work", () => {
    const confirm = buildRemoveWorktreeConfirm(subject({ dirty: { modified: 29, untracked: 3, ignored: 0 } }));
    expect(resolveText(confirm.confirmLabel)).toBe("Remove and discard changes");
    expect(confirm.warnings.map(resolveText).join(" ")).toContain("29 modified files and 3 untracked files");
    // The irreversibility is the point — uncommitted work has no reflog.
    expect(confirm.warnings.map(resolveText).join(" ")).toContain("cannot be recovered");
  });

  // A failed probe must degrade to the ordinary unforced confirm, never block
  // the removal or silently claim the worktree is clean.
  it("treats an unavailable probe as an ordinary unforced removal", () => {
    const confirm = buildRemoveWorktreeConfirm(subject({ dirty: null }));
    expect(resolveText(confirm.confirmLabel)).toBe("Remove worktree");
  });

  // Review finding (high): a lock forces the removal on its own, which also
  // overrides git's dirty check. With the probe unavailable we cannot say the
  // worktree is clean, so the loss must be disclosed rather than the dialog
  // mentioning only the lock. `git worktree lock` is *for* volumes that go
  // away, which is exactly when the probe fails — this is not a corner case.
  it("discloses possible data loss when a locked worktree's probe failed", () => {
    const confirm = buildRemoveWorktreeConfirm(subject({ locked: true, dirty: null }));
    const warnings = confirm.warnings.map(resolveText).join(" ");
    expect(warnings).toContain("could not check this worktree for uncommitted changes");
    expect(warnings).toContain("permanently delete");
    // Must not read as a routine removal when work may be destroyed.
    expect(resolveText(confirm.confirmLabel)).toBe("Remove and discard changes");
  });

  it("does not cry data loss for an unlocked failed probe, which stays unforced", () => {
    const confirm = buildRemoveWorktreeConfirm(subject({ locked: false, dirty: null }));
    expect(confirm.warnings.map(resolveText).join(" ")).not.toContain("could not check");
  });
});

// Review finding (P1): ignored files are invisible to `--untracked-files=all`,
// yet git deletes them on an UNFORCED remove. They must not make the worktree
// "dirty" (that would make every node_modules worktree unremovable) but they
// must be disclosed — a local .env is ignored too.
describe("ignored entries", () => {
  it("does not count as uncommitted work, so no force is demanded", () => {
    const dirty = { modified: 0, untracked: 0, ignored: 4 };
    expect(hasUncommittedWork(dirty)).toBe(false);
    const confirm = buildRemoveWorktreeConfirm(subject({ dirty }));
    expect(resolveText(confirm.confirmLabel)).toBe("Remove worktree");
  });

  it("is still disclosed in the warnings so nothing vanishes unmentioned", () => {
    const confirm = buildRemoveWorktreeConfirm(subject({ dirty: { modified: 0, untracked: 0, ignored: 4 } }));
    const warnings = confirm.warnings.map(resolveText).join(" ");
    expect(warnings).toContain("4 ignored entries");
    expect(warnings).toContain(".env");
  });
});
