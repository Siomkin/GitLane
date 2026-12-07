import { useTranslation } from "react-i18next";
import { handoffDestinationOptions, handoffSourceValid, startWorktreeHandoff } from "@/lib/worktreeHandoff";
import { workingChangeCount } from "@/lib/changeSummary";
import { validateBranchName } from "@/lib/refName";
import { trimTrailingSeparators } from "@/lib/paths";
import { isActiveWorktreePath } from "@/lib/worktrees";
import { BranchIcon, CopyIcon, FolderIcon, PlusIcon, TrashIcon, TreeIcon } from "@/components/ui/icons";
import { useRepo } from "@/store/repo";
import { useUi, worktreeMenuOf } from "@/store/ui";
import { MenuPanel, useBranchOp, type MenuItem } from "@/components/chrome/overlays/shared";
import { useRemoveWorktree } from "./useRemoveWorktree";

/** Right-click menu on a navigator worktree row. The row's left-click reveals
 * the worktree's tip in the graph (consistent with the branch/tag rows); this
 * menu is where *switching* to the worktree lives — "Open worktree" / "Open in
 * new tab" — alongside branch attachment, hand-off, copy path, and remove. The
 * active worktree omits only the actions that would reopen or remove itself. */
export function WorktreeContextMenu() {
  const { t } = useTranslation("navigation");
  const menu = useUi(worktreeMenuOf);
  const close = useUi((s) => s.closeOverlays);
  const requestPrompt = useUi((s) => s.requestPrompt);
  const openHandoff = useUi((s) => s.openHandoff);
  const showToast = useUi((s) => s.showToast);
  const summary = useRepo((s) => s.summary);
  const worktrees = useRepo((s) => s.worktrees);
  const changes = useRepo((s) => s.changes);
  const openWorktree = useRepo((s) => s.openWorktree);
  const createBranchInWorktree = useRepo((s) => s.createBranchInWorktree);
  const requestRemoveWorktree = useRemoveWorktree();
  const run = useBranchOp();
  if (!menu) return null;

  const { path, name, isMain } = menu;
  // The live worktree entry — its branch is the handoff subject. Normalize the
  // path compare (trailing slash) to match the handoff helpers.
  const wtEntry = worktrees.find((w) => trimTrailingSeparators(w.path) === trimTrailingSeparators(path));
  const wtBranch = wtEntry?.branch ?? null;
  // Removing the worktree backing the open tab would delete its directory out
  // from under the app, leaving the refresh pointing at a gone path. `isMain`
  // only flags the *primary* worktree, so when the app is opened on a linked
  // worktree it isn't enough — also match the open repo's own path/workdir
  // (the shared helper does both).
  const isActiveWorktree = isActiveWorktreePath(summary, path);
  // Groups: open/act on the worktree · copy · remove. An empty first group (the
  // active worktree offers nothing there) just disappears.
  const items: MenuItem[] = [];
  const remove: MenuItem[] = [];
  // The active worktree is already open, so opening it again is a no-op; only
  // offer the switch for the others. "Open worktree" switches the current tab
  // in place (one repository, one tab); "Open in new tab" is the deliberate
  // side-by-side action (GL-110).
  if (!isActiveWorktree) {
    items.push({
      label: t("menus.worktree.openWorktree"),
      icon: <FolderIcon className="h-4 w-4" />,
      onClick: () => {
        close();
        void openWorktree(path).catch((e) => showToast(e, "error"));
      },
    });
    items.push({
      label: t("menus.worktree.openInNewTab"),
      icon: <PlusIcon className="h-4 w-4" />,
      onClick: () => {
        close();
        void openWorktree(path, { newTab: true }).catch((e) => showToast(e, "error"));
      },
    });
  }
  // A detached worktree is useful as an inspection workspace, but users can
  // promote it in place once they decide to keep working from that commit.
  // Capture its oid in the prompt callback; the backend revalidates the exact
  // registered worktree + detached HEAD before `git switch -c` mutates it.
  if (!wtBranch && wtEntry?.head && !wtEntry.bare && !wtEntry.prunable) {
    const detachedHead = wtEntry.head;
    items.push({
      label: t("menus.worktree.createBranch"),
      icon: <BranchIcon className="h-4 w-4 text-[color:var(--accent)]" />,
      onClick: () =>
        requestPrompt({
          title: t("menus.worktree.createBranchTitle", { name }),
          message: t("menus.worktree.createBranchMessage", { shortSha: detachedHead.slice(0, 7) }),
          placeholder: t("menus.worktree.createBranchPlaceholder"),
          confirmLabel: t("menus.worktree.createBranchConfirm"),
          validate: validateBranchName,
          onSubmit: (branch) =>
            void run(() => createBranchInWorktree(path, branch, detachedHead)),
        }),
    });
  }
  // Hand the worktree's branch (and its uncommitted work) off to another
  // workspace (GL-74). Only when it has a branch, can still run the detach step
  // (not prunable), and a *valid* destination exists (bare / prunable worktrees
  // are filtered out) — never a dead click.
  if (
    wtBranch &&
    handoffSourceValid(worktrees, path) &&
    handoffDestinationOptions(worktrees, path).length > 0
  ) {
    const sourceChanges = isActiveWorktree ? workingChangeCount(changes) : null;
    items.push({
      label: t("menus.worktree.handOffBranchTo"),
      icon: <TreeIcon className="h-4 w-4 text-[color:var(--accent)]" />,
      onClick: () =>
        startWorktreeHandoff({
          branch: wtBranch,
          sourcePath: path,
          worktrees,
          sourceChanges,
          openHandoff,
          onNoDestinations: () => showToast(t("menus.worktree.noOtherWorktree"), "error"),
        }),
    });
  }
  const copy: MenuItem[] = [{
    label: t("menus.worktree.copyPath"),
    icon: <CopyIcon className="h-4 w-4" />,
    onClick: () => {
      close();
      void navigator.clipboard?.writeText(path);
    },
  }];
  // Don't offer removal of the primary worktree (git refuses) or the one
  // currently open in the app (it'd delete the active tab's directory).
  if (!isMain && !isActiveWorktree) {
    remove.push({
      label: t("menus.worktree.removeWorktree"),
      icon: <TrashIcon className="h-4 w-4" />,
      danger: true,
      // The confirm is built after probing the worktree for uncommitted work,
      // so a dirty worktree is warned about and force-removed on confirm rather
      // than dead-ending on git's refusal (GL-296).
      onClick: () =>
        void requestRemoveWorktree({ name, path }),
    });
  }

  // Heading names the subject like the commit/branch menus: worktree name (mono)
  // + its branch, with a main/linked marker.
  const heading = (
    <div className="flex w-full items-center gap-1.5">
      <TreeIcon className="h-3.5 w-3.5 shrink-0 text-[color:var(--accent)]" />
      <span className="min-w-0 flex-1 truncate font-mono text-[12px] font-medium text-neutral-800 dark:text-neutral-100">
        {name}
      </span>
      {isMain && <span className="shrink-0 text-[10px] font-medium text-[color:var(--accent)]">{t("menus.worktree.mainBadge")}</span>}
      {wtBranch && <span className="shrink-0 truncate font-mono text-[10.5px] text-neutral-400">{wtBranch}</span>}
    </div>
  );

  return (
    <MenuPanel
      left={menu.x}
      top={menu.y}
      groups={[items, copy, remove]}
      onClose={close}
      width={216}
      heading={heading}
    />
  );
}
