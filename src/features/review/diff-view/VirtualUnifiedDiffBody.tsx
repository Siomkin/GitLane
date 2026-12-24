// `UnifiedDiffBody` for panes that own their scrolling (GL-234): the same hunk-card rows,
// routed through `VirtualDiffList` so a huge file mounts only its visible rows
// instead of every line at once. "Show full diff" on a 50k-line lockfile used to
// build that whole tree as raw DOM.
//
// Deliberately narrower than `UnifiedDiff`: no hunk staging and no line comments,
// because the read-only panes that use this (file history, compare) offer
// neither. `UnifiedDiffBody` is for surfaces that render inline inside a
// page-level scroller and so cannot own a scroll container.
//
// Requires a positioned, bounded parent — `VirtualDiffList` fills it with
// `absolute inset-0` and owns the scrolling itself.

import type { FileDiff } from "@/lib/api";
import { languageForPath } from "@/lib/highlight";
import { UnifiedLine } from "./DiffBody";
import { DiffChromeRow } from "./rows/DiffChromeRow";
import type { HunkFocusTarget } from "@/features/review/diff-hunk-nav";
import type { ContextSource } from "@/features/review/context-expand/useContextExpand";
import { UNIFIED_LAYOUT, useDiffRows } from "./useDiffRows";
import { VirtualDiffList } from "./virtual-list/VirtualDiffList";

export function VirtualUnifiedDiffBody({
  file,
  repoPath = null,
  contextSource,
  testId,
  focus,
  hideHunkHeaders = false,
  dimContext = false,
}: {
  file: FileDiff;
  repoPath?: string | null;
  contextSource?: ContextSource;
  testId?: string;
  focus?: HunkFocusTarget | null;
  hideHunkHeaders?: boolean;
  dimContext?: boolean;
}) {
  const lang = languageForPath(file.path);
  const { listProps, currentHeader, onExpand } = useDiffRows(UNIFIED_LAYOUT, {
    file,
    focus,
    hideHunkHeaders,
    repoPath,
    contextSource,
  });
  return (
    <VirtualDiffList
      {...listProps}
      testId={testId}
      renderRow={(row, index) =>
        row.kind === "expanded" ? (
          <UnifiedLine line={row.line} lang={lang} dimContext />
        ) : row.kind === "line" ? (
          <UnifiedLine line={row.line} lang={lang} dimContext={dimContext} />
        ) : (
          <DiffChromeRow row={row} hunks={file.hunks} current={index === currentHeader} onExpand={onExpand} />
        )
      }
    />
  );
}
