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
import type { ConfirmRequest } from "@/store/ui";
import type { ResetMode, ResetPreview } from "@/lib/api";
import { previewConfirm, type ConfirmFn, type HeadPrecondition } from "./previewConfirm";

export type { ResetMode };

/** The three modes, in the order the menu shows them, with translation keys for
 * the label, confirm dialog copy, and confirm button. */
const MODES = [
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
  /** Guards the write against a HEAD that moved since the menu opened. Only
   * the right-click menus pass it: they reset the checked-out branch, so HEAD
   * drifting is the stale-operand risk. The drag-drop menu resets an arbitrary
   * branch (usually not HEAD) and relies on the preview lease instead. */
  headPrecondition?: HeadPrecondition;
  /** Extra labelled subjects for the confirm (drag-drop: the implicit checkout
   * step, GL-217). The right-click menus need none. */
  facts?: ConfirmRequest["facts"];
  /** When set, disables the `hard` mode row upfront with this reason — backend
   * hard reset never switches branches (GL-302 lease design), so drag-drop
   * disables `hard` for non-HEAD operands instead of failing after click. */
  hardDisabledReason?: string | null;
  resetBranchTo: (
    branch: string | null,
    oid: string,
    mode: ResetMode,
    preview: ResetPreview,
  ) => Promise<string>;
}

/** One reset mode, resolved: the row label both menus show verbatim, the rose
 * rule, and the confirm flow. The right-click submenu renders these as rows;
 * the drag-drop menu expands into the very same three after its Reset verb. */
export interface ResetModeAction {
  mode: ResetMode;
  label: string;
  /** Only `hard` destroys work, so only `hard` is always rose. */
  danger: boolean;
  disabled?: boolean;
  disabledReason?: string | null;
  confirm: () => void;
}

/** The reset verb family's one body (ADR 0004): every entry point that offers
 * soft/mixed/hard resolves its rows and its confirm copy from this map, so the
 * two menus stay one edit apart from never drifting. */
export function resetModeActions(opts: ResetSubmenuOptions): ResetModeAction[] {
  const {
    title,
    branch,
    oid,
    repoPath,
    requestConfirm,
    run,
    headPrecondition,
    facts,
    hardDisabledReason,
    resetBranchTo,
  } = opts;
  return MODES.map(({ mode, labelKey, messageKey, confirmKey }) => {
    const disabledReason = mode === "hard" ? (hardDisabledReason ?? null) : null;
    return {
      mode,
      label: i18n.t(labelKey),
      danger: mode === "hard",
      disabled: !!disabledReason,
      disabledReason,
      confirm: () =>
        void previewConfirm<ResetPreview>({
          requestConfirm,
          title,
          message: localized(messageKey),
          confirmLabel: localized(confirmKey),
          danger: mode === "hard",
          facts,
          preview: () =>
            repoPath
              ? // `branch` (not HEAD) is the ref being reset — the drop menu may
                // reset a branch that is not checked out, so the preview range
                // must anchor on it. Right-click resets HEAD's own branch, where
                // naming it changes nothing but the preview's mover line. GL-42.
                api.previewReset(repoPath, oid, mode, branch ?? undefined)
              : Promise.reject(new Error(i18n.t("navigation:menus.common.noRepository"))),
          onConfirm: (preview) => void run(() => resetBranchTo(branch, oid, mode, preview)),
          headPrecondition,
        }),
    };
  });
}

/** The three mode rows, ready to hang under a menu's Reset expander. */
export function resetSubmenu(opts: ResetSubmenuOptions): MenuItem[] {
  return resetModeActions(opts).map(({ label, danger, disabled, disabledReason, confirm }) => ({
    label,
    danger,
    disabled,
    disabledReason: disabledReason ?? undefined,
    onClick: confirm,
  }));
}
