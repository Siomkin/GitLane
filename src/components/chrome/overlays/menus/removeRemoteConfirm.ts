import { localized } from "@/lib/i18n";
import type { ConfirmRequest } from "@/store/ui";

/** The confirm shown before removing a remote, shared by the remote menu and
 * Repository settings. */
export const removeRemoteConfirm = (name: string, onConfirm: () => void): ConfirmRequest => ({
  title: localized("settings:repoSettings.remotes.removeConfirmTitle", { name }),
  message: localized("settings:repoSettings.remotes.removeConfirmMessage"),
  confirmLabel: localized("settings:repoSettings.remotes.removeConfirmButton"),
  danger: true,
  onConfirm,
});
