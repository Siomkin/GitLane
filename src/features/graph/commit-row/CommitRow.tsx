import { memo, type MouseEvent as ReactMouseEvent } from "react";
import { type CommitNode } from "@/lib/api";
import { commitDropTargetAttrs } from "@/lib/branchDragTargets";
import { cn } from "@/lib/cn";
import type { SupportedLocale } from "@/lib/i18n/locales";
import { isMac } from "@/lib/platform";
import { ShortcutId, matchesContextualEvent, shortcutById } from "@/lib/shortcuts";
import { focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { selectionForContextMenu } from "@/store/selection";
import { useUi, MenuKind } from "@/store/ui";
import { HighlightMatch } from "@/components/ui/HighlightMatch";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  computeColumnLayout,
  type GraphColumnLayout,
} from "@/features/graph/columns";
import { formatDate, formatFullDate } from "@/features/graph/historyRowShared";
import {
  DEFAULT_INLINE_MAX_VISIBLE,
  columnMaxVisibleForWidth,
} from "@/features/graph/refCluster";
import { NodeHoverCard } from "./NodeHoverCard";
import { RefCluster, RefClusterMode } from "./RefCluster";
import type { DetachedWorktreeAt } from "./useDetachedWorktrees";

const GRAPH_SELECT = shortcutById(ShortcutId.GraphSelect);
const GRAPH_SELECT_ADDITIVE = shortcutById(ShortcutId.GraphSelectAdditive);

function StoreCommitNodeHover({
  commit,
  graphColW,
  branchOffset,
  identityColors,
}: {
  commit: CommitNode;
  graphColW: number;
  branchOffset: number;
  identityColors?: Record<string, string>;
}) {
  const showCommitNodeIcons = useUi((state) => state.showCommitNodeIcons);
  if (!showCommitNodeIcons) return null;
  return (
    <NodeHoverCard
      commit={commit}
      graphColW={graphColW}
      branchOffset={branchOffset}
      identityColors={identityColors}
    />
  );
}

export const CommitRow = memo(function CommitRow({
  commit,
  currentBranch,
  selected,
  focused,
  flash,
  dimmed,
  query,
  top,
  rowHeight,
  graphColW,
  columnLayout,
  inlineMaxVisible = DEFAULT_INLINE_MAX_VISIBLE,
  dateShowTime = false,
  locale,
  showCommitNodeIcons,
  identityColors,
  isDetachedHead,
  detachedWorktrees,
  onSelect,
}: {
  commit: CommitNode;
  currentBranch: string | null;
  selected: boolean;
  focused: boolean;
  flash: boolean;
  /** Search/kind filter is active and this commit is not a match — fade it so
   * the matches stand out (the row stays in place, never removed). */
  dimmed: boolean;
  /** The active search query, used to mark the matched substring in the summary
   * (no-op under 3 chars). */
  query: string;
  top: number;
  rowHeight: number;
  graphColW: number;
  columnLayout?: GraphColumnLayout;
  /** Discrete visible ref cap for inline mode, derived from the Commit message
   * column width in HistoryWorkspace. */
  inlineMaxVisible?: number;
  dateShowTime?: boolean;
  locale?: SupportedLocale;
  showCommitNodeIcons?: boolean;
  identityColors?: Record<string, string>;
  isDetachedHead?: boolean;
  detachedWorktrees?: readonly DetachedWorktreeAt[];
  onSelect: (id: string, mods: { shift?: boolean; additive?: boolean }) => void;
}) {
  const layout =
    columnLayout ??
    computeColumnLayout(DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, graphColW);
  const { visibility, cssWidths } = layout;
  const hasHoistedRefMeta = detachedWorktrees !== undefined && isDetachedHead !== undefined;
  const hasRefs =
    !hasHoistedRefMeta || commit.refs.length > 0 || detachedWorktrees.length > 0 || isDetachedHead;

  const select = (e: ReactMouseEvent<HTMLDivElement>) =>
    onSelect(commit.id, { shift: e.shiftKey, additive: e.metaKey || e.ctrlKey });

  // Not a <button type="button">: the expanded ref cluster nests its own buttons (split/combine
  // chevron), and a button-in-button is invalid HTML that breaks keyboard/click
  // dispatch. A role="button" div keeps the row selectable by mouse and keyboard
  // while letting interactive children render legally.
  return (
    <div
      role="button"
      tabIndex={0}
      className={cn(
        "absolute left-0 flex w-full cursor-pointer select-none items-stretch text-left text-neutral-700 transition-opacity duration-150 dark:text-neutral-200",
        focusRing,
        // Isolate layout/paint only on bare rows: ref-bearing rows expand pills at
        // z-30 above the sibling z-20 ColumnHandle, which a containment stacking
        // context would trap and clip.
        !hasRefs && "[contain:layout_style_paint]",
        "bg-[var(--row-tint)] hover:[--row-tint:rgb(0_0_0/2.5%)] dark:hover:[--row-tint:rgb(255_255_255/2.5%)]",
        selected || focused ? "[--row-tint:var(--accent-soft)]" : "[--row-tint:transparent]",
        flash && "gp-reveal-flash",
        // A selected/focused row stays at full strength even when it doesn't
        // match, so the active selection never disappears into the dimmed list;
        // hover and keyboard focus also restore a dimmed row for inspection.
        dimmed && !selected && !focused && "opacity-25 hover:opacity-100 focus-within:opacity-100",
      )}
      style={{ top, height: rowHeight }}
      onClick={select}
      onKeyDown={(e) => {
        // Match the fixed contextual graph-selection shortcuts in `lib/shortcuts`
        // so chords Settings allows for global commands (e.g. ⌘/Ctrl+Enter,
        // Alt+Enter) bubble untouched to the global dispatcher.
        const isAdditive =
          matchesContextualEvent(GRAPH_SELECT_ADDITIVE, e, isMac) ||
          (!e.altKey && (e.code === "Space" || e.key === " ") && (e.metaKey || e.ctrlKey));
        if (!isAdditive && !matchesContextualEvent(GRAPH_SELECT, e, isMac)) return;
        e.preventDefault();
        onSelect(commit.id, { shift: e.shiftKey, additive: isAdditive });
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const currentSelection = useRepo.getState().selectedCommits;
        const selection = selectionForContextMenu(currentSelection, commit.id);
        if (!currentSelection.includes(commit.id)) {
          onSelect(commit.id, {});
        }
        useUi.getState().openMenu({
          kind: MenuKind.Commit,
          state: {
            x: e.clientX,
            y: e.clientY,
            sha: commit.id,
            shortSha: commit.shortId,
            selection,
          },
        });
      }}
      // A commit is a target only for a local branch: remote-tracking refs are
      // useful sources for local-branch operations, but are never writable.
      // The attributes declare the target; the pointer-drag controller
      // (hooks/branchPointerDrag) hit-tests them at release and opens the
      // action menu — the row itself stays passive, so a drag start still
      // re-renders nothing here.
      {...commitDropTargetAttrs(commit.id, commit.shortId)}
    >
      <div
        className={cn(
          "absolute bottom-0 left-0 top-0 w-[3px]",
          focused ? "bg-[var(--accent)]" : selected && "bg-[color:var(--accent)]/50",
        )}
      />
      {visibility.branchTag &&
        (hasRefs ? (
          <div
            data-testid="commit-branch-cell"
            className={cn(
              "group/branch relative z-10 shrink-0 hover:z-30 focus-within:z-30",
              // Fade only the strip's right padding so refs that fit stay sharp.
              "[mask-image:linear-gradient(to_right,black_calc(100%-0.5rem),transparent)] hover:mask-none focus-within:mask-none",
            )}
            style={{ width: cssWidths.branchTag }}
          >
            <div
              data-testid="commit-branch-strip"
              className={cn(
                "absolute inset-y-0 left-0 right-0 flex items-center gap-1.5 overflow-hidden px-2",
                "has-[>*]:group-hover/branch:right-auto has-[>*]:group-hover/branch:w-max has-[>*]:group-hover/branch:max-w-[min(520px,65vw)]",
                "has-[>*]:group-focus-within/branch:right-auto has-[>*]:group-focus-within/branch:w-max has-[>*]:group-focus-within/branch:max-w-[min(520px,65vw)]",
                // Paint the row tint over an opaque surface only behind the 22px pills.
                // Keep the full row as the hover target and the lanes visible above and below.
                "before:pointer-events-none before:absolute before:inset-x-2 before:-z-10 before:hidden before:h-[22px] before:rounded-md",
                "before:bg-white dark:before:bg-neutral-800 before:bg-[linear-gradient(var(--row-tint),var(--row-tint))]",
                "has-[>*]:group-hover/branch:before:block has-[>*]:group-focus-within/branch:before:block",
              )}
            >
              <RefCluster
                refs={commit.refs}
                currentBranch={currentBranch}
                commitId={commit.id}
                detachedWorktrees={detachedWorktrees}
                isDetachedHead={isDetachedHead}
                mode={RefClusterMode.Column}
                maxVisible={columnMaxVisibleForWidth(layout.widths.branchTag)}
              />
            </div>
          </div>
        ) : (
          <div
            data-testid="commit-branch-cell"
            className="shrink-0"
            style={{ width: cssWidths.branchTag }}
          />
        ))}
      {visibility.graph && (
        <>
          <div className="shrink-0" style={{ width: cssWidths.graph }} />
          {!commit.stash &&
            (showCommitNodeIcons === undefined ? (
              <StoreCommitNodeHover
                commit={commit}
                graphColW={layout.graphColW}
                branchOffset={layout.branchOffset}
                identityColors={identityColors}
              />
            ) : (
              showCommitNodeIcons && (
                <NodeHoverCard
                  commit={commit}
                  graphColW={layout.graphColW}
                  branchOffset={layout.branchOffset}
                  identityColors={identityColors}
                />
              )
            ))}
        </>
      )}
      {visibility.message && (
        <div
          data-testid="commit-message-cell"
          className="z-10 flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden px-3.5"
        >
          {!visibility.branchTag && hasRefs && (
            <RefCluster
              refs={commit.refs}
              currentBranch={currentBranch}
              commitId={commit.id}
              detachedWorktrees={detachedWorktrees}
              isDetachedHead={isDetachedHead}
              mode={RefClusterMode.Inline}
              maxVisible={inlineMaxVisible}
            />
          )}
          <span className="min-w-0 flex-1 truncate text-[13px] text-neutral-700 dark:text-neutral-200">
            <HighlightMatch text={commit.summary} query={query} />
          </span>
        </div>
      )}
      {visibility.author && (
        <div
          data-testid="commit-author-cell"
          title={commit.authorEmail ? `${commit.authorName} <${commit.authorEmail}>` : commit.authorName}
          style={{ width: cssWidths.author }}
          className="z-10 flex shrink-0 items-center truncate px-3 text-[12.5px] text-neutral-500 dark:text-neutral-400"
        >
          <span className="truncate">{commit.authorName}</span>
        </div>
      )}
      {visibility.date && (
        <div
          data-testid="commit-date-cell"
          title={formatFullDate(commit.timestamp, locale)}
          style={layout.isCustom ? { width: cssWidths.date } : undefined}
          className="z-10 flex shrink-0 items-center justify-end overflow-hidden whitespace-nowrap pl-2 pr-4 font-mono text-xs text-neutral-400"
        >
          <span className="truncate">
            {formatDate(commit.timestamp, { showTime: dateShowTime, locale })}
          </span>
        </div>
      )}
      {visibility.sha && (
        <div
          data-testid="commit-sha-cell"
          title={commit.id}
          style={{ width: cssWidths.sha }}
          className="z-10 flex shrink-0 items-center justify-end whitespace-nowrap pl-2 pr-4 font-mono text-xs text-neutral-400"
        >
          {commit.shortId}
        </div>
      )}
    </div>
  );
});
