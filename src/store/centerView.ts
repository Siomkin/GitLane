// Which workspace owns the center pane — the single encoding of the app's
// priority-ordered view machine. An active conflict operation supersedes
// everything until the user minimizes it to browse the repo; the PR view follows the tab;
// a history inspection (compare / file history) and the stacked review are
// overlays raised on top of whichever tab is active; the changes tab splits
// into the multi-file vs single-file review; and a committed file opened from
// the inspector reviews in place of the graph. `CenterWorkspace` maps the key
// to a component and derives the error boundary's reset keys from the same
// decision, so the dispatch can't drift apart. It lives in `store` (not
// `app-shell`) so the keyboard dispatcher in `components/chrome` can ask "am I
// already on the graph?" through the same derivation, and not under `store/ui/`
// because it reads a repo type.

import type { LeftTab } from "@/lib/ui";
import {
  ChangeSource,
  type FileViewState,
  type SelectedFile,
  type WorkingChangeSource,
} from "./repo/types";
import type { RepoDataState } from "./repo/types/data";
import type { ViewRoutingSlice } from "./ui/viewRouting";

export type CenterViewKey =
  | "conflict"
  | "pulls"
  | "inspect"
  | "stacked"
  | "file"
  | "changes"
  | "review"
  | "review-commit"
  | "history";

export interface CenterViewInput {
  /** An active merge/rebase/cherry-pick/revert (repo store `operation`) whose
   * workspace is not minimized. */
  inConflict: boolean;
  /** The toolbar tab (ui store `leftTab`). */
  leftTab: LeftTab;
  /** A commit-range comparison is open (repo store `compare`). */
  comparing: boolean;
  /** The file-history/blame inspector is open (repo store `fileHistory`). */
  fileHistoryOpen: boolean;
  /** A stacked all-files review is open (ui store `stackedReview`). */
  stackedReviewOpen: boolean;
  /** A repository file is open read-only from the Files tab (repo store
   * `fileView`). Ranked just below the stacked review: a stacked review opened
   * later shows on top (the file view resurfaces when it closes), while
   * `openRepoFile` closes any stacked review so a file opened later wins too. */
  fileViewOpen: boolean;
  /** Changes tab flavour: true = stacked all-files, false = single-file review. */
  changesAll: boolean;
  /** Source of the selected file, when one is selected (repo store `selectedFile`). */
  selectedFileSource: ChangeSource | null;
}

export function deriveCenterView(input: CenterViewInput): CenterViewKey {
  if (input.inConflict) return "conflict";
  if (input.leftTab === "pulls") return "pulls";
  if (input.comparing || input.fileHistoryOpen) return "inspect";
  if (input.stackedReviewOpen) return "stacked";
  if (input.fileViewOpen) return "file";
  if (input.leftTab === "changes") return input.changesAll ? "changes" : "review";
  if (input.selectedFileSource === "commit") return "review-commit";
  return "history";
}

/** The derivation's input read from the two stores — the one mapping, so a new
 * view input is added here once rather than at every caller. */
export function centerViewInputOf(
  repo: Pick<RepoDataState, "operation" | "compare" | "fileHistory" | "fileView" | "selectedFile">,
  ui: Pick<ViewRoutingSlice, "leftTab" | "stackedReview" | "changesAll" | "conflictMinimized">,
): CenterViewInput {
  return {
    inConflict: !!repo.operation && ui.conflictMinimized?.kind !== repo.operation.kind,
    leftTab: ui.leftTab,
    comparing: !!repo.compare,
    fileHistoryOpen: !!repo.fileHistory,
    stackedReviewOpen: !!ui.stackedReview,
    fileViewOpen: !!repo.fileView && repo.fileView.surface !== "diff",
    changesAll: ui.changesAll,
    selectedFileSource: repo.selectedFile?.source ?? null,
  };
}

/** Whether the pinned branch navigator is currently docked as a persistent left
 * sidebar. Docked only on the commit history graph; yields on every other
 * workspace so diffs, reviews, conflicts, PRs, and file views reclaim full width. */
export function isNavSidebarDocked(view: CenterViewKey, navPinned: boolean): boolean {
  return navPinned && view === "history";
}

/** Active file path in a committed-file list (`CommitInspector`,
 * `MergedSelectionInspector`, `RangeSelectionInspector`). Non-null only when
 * that single-file diff actually owns the center pane. */
export function activeCommittedFilePath(
  view: CenterViewKey,
  selectedFile: Pick<SelectedFile, "path" | "source"> | null,
): string | null {
  return view === "review-commit" && selectedFile?.source === ChangeSource.Commit ? selectedFile.path : null;
}

/** Active file path in `WorkingInspector`. Non-null only while the single-file
 * working review owns the center pane; Staging-area view additionally requires
 * matching the `unstaged`/`staged` bucket, whereas Include view passes no
 * bucket because it renders one unified diff per path. */
export function activeWorkingFilePath(
  view: CenterViewKey,
  selectedFile: Pick<SelectedFile, "path" | "source"> | null,
  bucket?: WorkingChangeSource,
): string | null {
  if (view !== "review" || !selectedFile || selectedFile.source === ChangeSource.Commit) return null;
  if (bucket && selectedFile.source !== bucket) return null;
  return selectedFile.path;
}

/** Keyboard-navigation cursor in `WorkingInspector`. Matches
 * `activeWorkingFilePath` on normal views (so `↓`/`↑` enters at the ends from
 * the graph, all-files, or file viewer), and preserves the underlying working
 * selection behind overlays that `selectFile` does not dismiss so repeated
 * arrow presses keep advancing. */
export function workingFileCursorPath(
  view: CenterViewKey,
  selectedFile: Pick<SelectedFile, "path" | "source"> | null,
  bucket?: WorkingChangeSource,
): string | null {
  const effectiveView =
    view === "stacked" || view === "inspect" || view === "conflict" ? "review" : view;
  return activeWorkingFilePath(effectiveView, selectedFile, bucket);
}

/** Active file path in `FilesPanel`. Non-null only while the standalone file
 * viewer owns the center pane (`view === "file"`, excluding inline diff edit)
 * and matches the currently displayed worktree/commit context. */
export function activeRepoFilePath(
  view: CenterViewKey,
  fileView: Pick<FileViewState, "path" | "oid"> | null,
  commitOid: string | null,
): string | null {
  if (view !== "file" || !fileView) return null;
  return (fileView.oid ?? null) === commitOid ? fileView.path : null;
}
