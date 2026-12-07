import { api } from "@/lib/api";
import type { ForcePushPreview } from "@/lib/api";
import { i18n, localized } from "@/lib/i18n";
import { previewConfirm } from "./previewConfirm";
import type { ConfirmFn } from "./previewConfirm";

/** Shared `--force-with-lease` preview/confirm used by the branch danger menu
 * and the action-bar Force push control. */
export function confirmLeasedForcePush({
  requestConfirm,
  repoPath,
  branch,
  forcePush,
  run,
}: {
  requestConfirm: ConfirmFn;
  repoPath: string | null;
  branch: string;
  forcePush: (branch: string, preview: ForcePushPreview) => Promise<string>;
  run: (op: () => Promise<string>) => void;
}): void {
  void previewConfirm({
    requestConfirm,
    title: localized("navigation:menus.forcePushConfirm.title", { branch }),
    message: localized("navigation:menus.forcePushConfirm.message"),
    confirmLabel: localized("navigation:menus.forcePushConfirm.confirmLabel"),
    danger: true,
    preview: () =>
      repoPath
        ? api.previewForcePush(repoPath, branch)
        : Promise.reject(new Error(i18n.t("navigation:menus.common.noRepository"))),
    onConfirm: (impact) => void run(() => forcePush(branch, impact)),
  });
}
