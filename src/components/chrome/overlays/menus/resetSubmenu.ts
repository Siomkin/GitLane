// The reset verb family, once (GL-359).
//
// ADR 0004 requires the reset block to read identically in the branch and commit
// menus. It did — because it was copy-pasted: `resetMode` was defined twice with
// the same name, same signature and same body apart from the target expression,
// and the three child rows below it were duplicated character-for-character,
// including the strings. An invariant enforced by copy-paste and a rendering
// test is one edit away from not holding, so it lives here instead.

import { api } from "@/lib/api";
import { i18n, localized, type ResolvableText } from "@/lib/i18n";
import type { MenuItem } from "@/components/chrome/overlays/shared";
import type { ResetMode, ResetPreview } from "@/lib/api";
import { previewConfirm, type ConfirmFn, type HeadPrecondition } from "./previewConfirm";

export type { ResetMode };

/** The three modes, in the order the menu shows them, with translation keys for
 * the label, confirm dialog copy, and confirm button. Exported so the drop
 * action menu's reset rows reuse the exact same per-mode copy (ADR 0004) —
 * a reset menu that drifts from this list is a reset menu that drifted from
 * the branch and commit context menus. */
export const MODES = [
  {
    mode: "soft",
    labelKey: "navigation:menus.resetSubmenu.softLabel",
    messageKey: "navigation:menus.resetSubmenu.softMessage",
    confirmKey: "navigation:menus.resetSubmenu.confirmSoft",
  },
  {
    mode: "mixed",
    labelKey: "navigation:menus.resetSubmenu.mixedLabel",
    messageKey: "navigation:menus.resetSubmenu.mixedMessage",
    confirmKey: "navigation:menus.resetSubmenu.confirmMixed",
  },
  {
    mode: "hard",
    labelKey: "navigation:menus.resetSubmenu.hardLabel",
    messageKey: "navigation:menus.resetSubmenu.hardMessage",
    confirmKey: "navigation:menus.resetSubmenu.confirmHard",
  },
] as const;

export interface ResetSubmenuOptions {
  /** Confirm-dialog title, e.g. `Reset main to c2abcde?`. Display only, and
   * deliberately not derived from `branch`: a detached checkout resets with a
   * null branch but must still read "HEAD" rather than "null". */
  title: ResolvableText;
  /** Branch being moved, or null when detached — the `resetBranchTo` operand. */
  branch: string | null;
  /** Commit the branch is reset to. */
  oid: string;
  repoPath: string | null;
  requestConfirm: ConfirmFn;
  /** Runs the write and toasts its failure (`useBranchOp`). */
  run: (op: () => Promise<string>) => void;
  /** Guards the write against a HEAD that moved since the menu opened. */
  headPrecondition: HeadPrecondition;
  resetBranchTo: (
    branch: string | null,
    oid: string,
    mode: ResetMode,
    preview: ResetPreview,
  ) => Promise<string>;
}

/** The three mode rows, ready to hang under a menu's Reset expander. */
export function resetSubmenu(opts: ResetSubmenuOptions): MenuItem[] {
  const { title, branch, oid, repoPath, requestConfirm, run, headPrecondition, resetBranchTo } = opts;
  return MODES.map(({ mode, labelKey, messageKey, confirmKey }) => ({
    label: i18n.t(labelKey),
    // Only `hard` destroys work, so only `hard` is always rose. The expander
    // above carries `tone: "danger"` for the group as a whole.
    danger: mode === "hard",
    onClick: () =>
      void previewConfirm<ResetPreview>({
        requestConfirm,
        title,
        message: localized(messageKey),
        confirmLabel: localized(confirmKey),
        danger: mode === "hard",
        preview: () =>
          repoPath
            ? api.previewReset(repoPath, oid, mode)
            : Promise.reject(new Error(i18n.t("navigation:menus.common.noRepository"))),
        onConfirm: (preview) => void run(() => resetBranchTo(branch, oid, mode, preview)),
        headPrecondition,
      }),
  }));
}
