// Shared types for the changed-files list (flat Path mode / collapsible Tree
// mode) used by every changed-files surface — the selected-commit inspector, the
// working-changes inspector, and the merged multi-commit selection (GL-28).

import type { FileChange } from "@/lib/api";

/** The two ways a changed-files list can be laid out — the `FileListView` const
 * (values) and its type. Canonical definition lives in `@/lib/ui` so the ui
 * store can share it without importing from features. */
export { FileListView } from "@/lib/ui";

/** A stage / unstage affordance attached to a file row or a folder roll-up.
 * `disabledReason`, when set, blocks the action and is shown as the tooltip. */
export interface FileRowAction {
  tone: "stage" | "unstage";
  onAction: () => void;
  disabledReason?: string | null;
  /** Set for the Include view: render an always-visible three-state checkbox at
   * the row's leading edge instead of the hover stage/unstage button. */
  checked?: boolean | "mixed";
}

/** Extra leading inset a row needs when it carries an include checkbox. */
export const CHECKBOX_INSET = 22;

/** The old path a renamed file's row shows. A copy keeps its source, so it has none. */
export const movedFrom = (file: Pick<FileChange, "status" | "previousPath">) =>
  file.status === "R" ? file.previousPath : undefined;

/** Height of a Path-mode row: name and folder, plus a line each for the old path
 * and the advanced-state message. The virtual list positions rows by it. */
export const pathRowHeight = (file: FileChange) =>
  42 + (movedFrom(file) ? 14 : 0) + (file.advanced ? 14 : 0);
