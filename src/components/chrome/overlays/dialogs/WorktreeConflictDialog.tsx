import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing, MONO_FONT } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { WarningIcon } from "@/components/ui/icons";
import {
  DIALOG_LAYER,
  DialogCancelButton,
  DialogFooter,
  DialogPrimaryButton,
  DialogTitle,
  ModalFrame,
} from "./frame";

/** Shown when a rebase executed in another (non-active) worktree pauses on merge
 * conflicts. Keeps the current tab in place and lets the user jump to the
 * conflicted worktree in the current tab, in a new tab, or stay put. */
export function WorktreeConflictDialog() {
  const { t } = useTranslation("navigation");
  const dialog = useUi((s) => s.worktreeConflictDialog);
  const close = useUi((s) => s.closeWorktreeConflictDialog);
  const openWorktree = useRepo((s) => s.openWorktree);

  if (!dialog) return null;

  const title = t("dialogs.worktreeConflict.title");
  const openTarget = (newTab: boolean) => {
    const targetPath = dialog.path;
    close();
    void openWorktree(targetPath, newTab ? { newTab: true } : undefined).catch((e) =>
      useUi.getState().showToast(e, "error"),
    );
  };

  return (
    <ModalFrame z={DIALOG_LAYER.Top} label={title} onDismiss={close}>
      <div className="flex gap-3">
        <div
          aria-hidden
          className="grid h-9 w-9 flex-none place-items-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400"
        >
          <WarningIcon className="h-[18px] w-[18px]" />
        </div>
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere] [text-box-edge:cap_alphabetic] [text-box-trim:trim-both]">
          <DialogTitle>{title}</DialogTitle>
          <div className="mt-[5.5px] text-[12.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            {t("dialogs.worktreeConflict.message", { name: dialog.name })}
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-black/10 bg-black/[0.025] px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.035]">
        <div className="text-[11.5px] text-neutral-500 dark:text-neutral-400">
          {t("menus.rebaseConfirm.factWorktree")}
        </div>
        <div className="mt-0.5 text-[12.5px] font-medium text-neutral-800 dark:text-neutral-100">
          {dialog.name}
        </div>
        <div
          className="mt-0.5 truncate text-[11px] text-neutral-500 dark:text-neutral-400"
          style={{ fontFamily: MONO_FONT }}
          title={dialog.path}
        >
          {dialog.path}
        </div>
      </div>

      <DialogFooter>
        <DialogCancelButton onClick={close}>
          {t("dialogs.worktreeConflict.stayHere")}
        </DialogCancelButton>
        <button
          type="button"
          onClick={() => openTarget(true)}
          className={cn(
            "h-9 rounded-lg border border-black/10 bg-transparent px-3.5 text-[13px] font-medium text-neutral-700 transition hover:bg-black/5 dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/10",
            focusRing,
          )}
        >
          {t("dialogs.worktreeConflict.openInNewTab")}
        </button>
        <DialogPrimaryButton onClick={() => openTarget(false)} autoFocus>
          {t("dialogs.worktreeConflict.openWorktree")}
        </DialogPrimaryButton>
      </DialogFooter>
    </ModalFrame>
  );
}
