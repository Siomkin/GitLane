import type { WorktreeDirtyState } from "@/lib/api";
import { localized, resolveText, type LocalizedText, type ResolvableText } from "@/lib/i18n";

/** What the removal is acting on, gathered from the live worktree entry / lease preview. */
export interface RemoveWorktreeSubject {
  name: string;
  path: string;
  /** Checked-out branch, or null when the worktree is detached. */
  branch: string | null;
  /** HEAD oid — the only handle on a detached worktree's commits. */
  head?: string | null;
  locked: boolean;
  /** Probed uncommitted work from the lease preview (ignored disclosed, not leased). */
  dirty: WorktreeDirtyState | null;
}

/** The confirm content. Execute derives force from the lease, not from here. */
export interface RemoveWorktreeConfirm {
  title: ResolvableText;
  message: ResolvableText;
  details: ResolvableText[];
  warnings: ResolvableText[];
  confirmLabel: ResolvableText;
}

/** True when the probe found work that a removal would destroy.
 *
 * Ignored entries are excluded on purpose: git deletes them on an *unforced*
 * removal, so they neither make the worktree dirty nor require a force. They
 * are disclosed separately — see {@link describeIgnoredEntries}. */
export function hasUncommittedWork(dirty: WorktreeDirtyState | null): dirty is WorktreeDirtyState {
  return !!dirty && dirty.modified + dirty.untracked > 0;
}

function localizedIgnoredEntries(dirty: WorktreeDirtyState | null): LocalizedText | null {
  if (!dirty || dirty.ignored <= 0) return null;
  return localized("navigation:menus.removeWorktreeConfirm.ignoredSentence", {
    entries: localized("navigation:menus.removeWorktreeConfirm.ignoredEntry", { count: dirty.ignored }),
  });
}

/** A sentence disclosing ignored entries a removal would delete, or null when
 * there are none.
 *
 * Git's own model says ignored files are regenerable, which is why it deletes
 * them without a force — and why withholding a worktree over them would make
 * every JS checkout (`node_modules/`) permanently unremovable. But "ignored" is
 * not "worthless": a local `.env` is ignored too. Naming the count is the
 * difference between a cleanup and a silent loss. */
export function describeIgnoredEntries(dirty: WorktreeDirtyState | null): string | null {
  const note = localizedIgnoredEntries(dirty);
  return note ? resolveText(note) : null;
}

function localizedUncommittedWork(dirty: WorktreeDirtyState): ResolvableText {
  const modified =
    dirty.modified > 0
      ? localized("navigation:menus.removeWorktreeConfirm.modifiedFile", { count: dirty.modified })
      : null;
  const untracked =
    dirty.untracked > 0
      ? localized("navigation:menus.removeWorktreeConfirm.untrackedFile", { count: dirty.untracked })
      : null;
  if (modified && untracked) {
    return localized("navigation:menus.removeWorktreeConfirm.uncommittedBoth", { modified, untracked });
  }
  return modified ?? untracked ?? "";
}

/** One phrase naming the uncommitted work, e.g. "29 modified files and 3
 * untracked files". Only the non-zero halves appear. */
export function describeUncommittedWork(dirty: WorktreeDirtyState): string {
  return resolveText(localizedUncommittedWork(dirty));
}

/** Build the removal confirm.
 *
 * The default stays *unforced* so git's own safety check applies. Force is
 * turned on only when this build knows git would otherwise refuse — the
 * worktree is dirty, locked, or both — and in that case the dialog says
 * plainly what is being given up rather than leaving the user to discover it
 * from a `fatal:` toast with no way forward (GL-296).
 */
export function buildRemoveWorktreeConfirm(
  subject: RemoveWorktreeSubject,
): RemoveWorktreeConfirm {
  const { name, path, branch, head, locked, dirty } = subject;
  const details: ResolvableText[] = [localized("navigation:menus.removeWorktreeConfirm.detailPath", { path })];
  const warnings: ResolvableText[] = [];

  // "Its branch and commits are kept" only holds when a branch anchors them. A
  // detached worktree's HEAD is the last thing keeping its commit reachable.
  if (branch) {
    details.push(localized("navigation:menus.removeWorktreeConfirm.detailBranchKept", { branch }));
  } else {
    warnings.push(
      head
        ? localized("navigation:menus.removeWorktreeConfirm.warningDetachedWithHead", {
            shortSha: head.slice(0, 7),
          })
        : localized("navigation:menus.removeWorktreeConfirm.warningDetached"),
    );
  }

  const uncommitted = hasUncommittedWork(dirty);
  if (uncommitted) {
    // Uncommitted work is the one loss with no recovery path: unlike a stranded
    // commit (reflog) or a deleted branch (reflog), it was never in the object
    // database at all. Say so explicitly.
    warnings.push(
      localized("navigation:menus.removeWorktreeConfirm.warningUncommitted", {
        work: localizedUncommittedWork(dirty),
      }),
    );
  }
  const ignoredNote = localizedIgnoredEntries(dirty);
  if (ignoredNote) warnings.push(ignoredNote);
  if (locked) {
    warnings.push(localized("navigation:menus.removeWorktreeConfirm.warningLocked"));
  }

  // A lock forces the removal on its own (`--force --force`), which also
  // overrides git's dirty check. So when the probe could not tell us whether
  // there is uncommitted work, a locked removal would destroy it having warned
  // only about the lock. That combination is not exotic — `git worktree lock`
  // exists for worktrees on removable or network volumes, which is exactly when
  // `git status` fails. Disclose the unknown rather than implying it is clean.
  // (Unlocked stays unforced, so git itself still refuses a dirty removal and
  // nothing can be lost silently there.)
  const unknownWork = dirty === null && locked;
  if (unknownWork) {
    warnings.push(localized("navigation:menus.removeWorktreeConfirm.warningUnknownWork"));
  }

  const mayDestroyWork = uncommitted || unknownWork;
  return {
    title: localized("navigation:menus.removeWorktreeConfirm.title", { name }),
    message: uncommitted
      ? localized("navigation:menus.removeWorktreeConfirm.messageDirty", { name })
      : localized("navigation:menus.removeWorktreeConfirm.messageClean", { name }),
    details,
    warnings,
    // Naming the destruction in the button keeps the discard from riding along
    // invisibly on a generic "Remove worktree" — including when the loss is
    // possible-but-unconfirmed.
    confirmLabel: mayDestroyWork
      ? localized("navigation:menus.removeWorktreeConfirm.confirmDiscard")
      : localized("navigation:menus.removeWorktreeConfirm.confirmClean"),
  };
}
