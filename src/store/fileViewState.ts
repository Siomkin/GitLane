// Pure view-state predicates + shared copy for the center-pane file viewer
// (GL-211/GL-212). No store, no IPC — the actions in `repo/filesActions.ts`
// apply these, and the workspace renders them, so both read the same rules
// about when a viewer is dirty, holds a draft, and may edit in place.

import { localized, t } from "@/lib/i18n";
import { isRemoteLocator } from "@/lib/paths";
import { lineEndingOf, toLf } from "@/lib/lineEndings";
import type { FileViewState } from "./repo/types";

/** Shared copy for the "you have unsaved edits" confirmation, used both when
 * closing/leaving the editor and when opening another file over a dirty one. */
export const discardUnsavedConfirm = () =>
  ({
    title: localized("errors:files.discardUnsavedTitle"),
    message: localized("errors:files.discardUnsavedMessage"),
    confirmLabel: localized("errors:files.discardUnsavedConfirm"),
    danger: true,
  }) as const;

/** Whether the file's editable buffer diverges from its last-saved text. Derived
 * (not stored) so a save that republishes `content.text` clears it for free. The
 * draft is held with LF line breaks (see {@link toLf}), so compare in LF. */
export const isFileViewDirty = (fileView: FileViewState | null): boolean =>
  !!fileView?.edit && fileView.edit.draft !== toLf(fileView.content?.text ?? "");

/** Whether leaving the editor can't just happen: `guardDirtyFileView` will either
 * ask first (dirty) or refuse (a save is still committing). */
export const fileViewHoldsDraft = (fileView: FileViewState | null): boolean =>
  !!fileView?.edit?.saving || isFileViewDirty(fileView);

/** Why a readable text file still can't be edited, or null. Mixed line endings
 * (CRLF and LF, or a lone CR) have no single style to write back, and the
 * editor's textarea would silently normalize them. Commit views (issue #714)
 * are inherently read-only and never render a disabled Edit button. */
export const fileViewEditBlockedReason = (
  fileView: FileViewState | null,
  repoPath?: string | null,
): string | null =>
  fileView?.oid
    ? null
    : repoPath && isRemoteLocator(repoPath)
      ? t("errors:files.remoteReadOnly")
      : fileView?.content?.text != null && lineEndingOf(fileView.content.text) === "mixed"
        ? t("errors:files.mixedLineEndingsReadOnly")
        : null;

/** Whether a file's current content can be edited in place. Truncated (>2 MiB)
 * and binary reads are refused: the buffer holds only a prefix (or no text), so
 * saving it would destroy the unseen remainder. A commit view (issue #714) is
 * never editable — immutable history has no write-back. */
export const isFileViewEditable = (
  fileView: FileViewState | null,
  repoPath?: string | null,
): boolean =>
  !!fileView?.content &&
  !fileView.oid &&
  !fileView.content.binary &&
  !fileView.content.truncated &&
  fileView.content.text != null &&
  typeof fileView.content.expectedState === "string" &&
  fileView.content.expectedState.length > 0 &&
  fileViewEditBlockedReason(fileView, repoPath) === null;
