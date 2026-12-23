import type { VirtualItem } from "@tanstack/react-virtual";
import type { ChangeSummary } from "@/lib/changeSummary";
import type { SupportedLocale } from "@/lib/i18n/locales";
import { WIP_SELECTION_ID } from "@/store/selection";
import { CommitRow } from "@/features/graph/commit-row";
import {
  EMPTY_DETACHED_WORKTREES,
  type DetachedWorktreeAt,
} from "@/features/graph/commit-row/useDetachedWorktrees";
import type { GraphColumnLayout } from "@/features/graph/columns";
import type { HistoryRow } from "./model/historyRows";
import { LoadMoreRow } from "./LoadMoreRow";
import { graphLaneX } from "@/features/graph/palette";
import { StashContextRow, StashFallbackRow, StashRow } from "./StashRows";
import { WipRow } from "./WipRow";

/** Dispatches a single virtualized history row to its concrete row component. */
export function HistoryRowItem({
  item,
  row,
  scrollMargin,
  columnLayout,
  inlineMaxVisible,
  dateShowTime,
  locale,
  showCommitNodeIcons,
  identityColors,
  detachedHeadOid,
  detachedWorktreesByOid,
  currentBranch,
  selectedSet,
  selectedCommit,
  wipSelected,
  flashId,
  filtering,
  matchedIds,
  deferredQuery,
  changeSummary,
  fallbackNodeX,
  loadingMoreHistory,
  onSelectCommit,
  onSelectWip,
  onLoadMore,
}: {
  item: VirtualItem;
  row: HistoryRow;
  scrollMargin: number;
  columnLayout: GraphColumnLayout;
  inlineMaxVisible?: number;
  dateShowTime?: boolean;
  locale: SupportedLocale;
  showCommitNodeIcons: boolean;
  identityColors: Record<string, string>;
  detachedHeadOid: string | null;
  detachedWorktreesByOid: ReadonlyMap<string, readonly DetachedWorktreeAt[]>;
  currentBranch: string | null;
  selectedSet: Set<string>;
  selectedCommit: string | null;
  wipSelected: boolean;
  flashId: string | null;
  filtering: boolean;
  matchedIds: Set<string> | null;
  deferredQuery: string;
  changeSummary: ChangeSummary;
  fallbackNodeX: number;
  loadingMoreHistory: boolean;
  onSelectCommit: (id: string, mods: { shift?: boolean; additive?: boolean }) => void;
  onSelectWip: () => void;
  onLoadMore: () => void;
}) {
  const top = item.start - scrollMargin;

  if (row.kind === "stash") {
    return (
      <StashRow
        stash={row.stash}
        top={top}
        rowHeight={item.size}
        graphColW={columnLayout.graphColW}
        columnLayout={columnLayout}
        nodeX={graphLaneX(row.markerLane)}
        selected={selectedSet.has(row.stash.oid)}
        focused={selectedCommit === row.stash.oid}
        flash={flashId === row.stash.oid}
        dimmed={filtering}
        onSelect={onSelectCommit}
      />
    );
  }

  if (row.kind === "wip") {
    return (
      <WipRow
        top={top}
        rowHeight={item.size}
        graphColW={columnLayout.graphColW}
        columnLayout={columnLayout}
        selected={wipSelected}
        dimmed={filtering}
        summary={changeSummary}
        onSelect={(mods) =>
          mods.shift || mods.additive
            ? onSelectCommit(WIP_SELECTION_ID, mods)
            : onSelectWip()
        }
      />
    );
  }

  if (row.kind === "stash-context") {
    return (
      <StashContextRow
        commit={row.commit}
        top={top}
        rowHeight={item.size}
        graphColW={columnLayout.graphColW}
        columnLayout={columnLayout}
        dateShowTime={dateShowTime}
        nodeX={graphLaneX(row.markerLane)}
        dimmed={matchedIds !== null && !matchedIds.has(row.commit.id)}
      />
    );
  }

  if (row.kind === "commit") {
    return (
      <CommitRow
        commit={row.commit}
        currentBranch={currentBranch}
        selected={selectedSet.has(row.commit.id)}
        focused={selectedCommit === row.commit.id}
        flash={flashId === row.commit.id}
        dimmed={matchedIds !== null && !matchedIds.has(row.commit.id)}
        query={deferredQuery}
        top={top}
        rowHeight={item.size}
        graphColW={columnLayout.graphColW}
        columnLayout={columnLayout}
        inlineMaxVisible={inlineMaxVisible}
        dateShowTime={dateShowTime}
        locale={locale}
        showCommitNodeIcons={showCommitNodeIcons}
        identityColors={identityColors}
        isDetachedHead={detachedHeadOid === row.commit.id}
        detachedWorktrees={detachedWorktreesByOid.get(row.commit.id) ?? EMPTY_DETACHED_WORKTREES}
        onSelect={onSelectCommit}
      />
    );
  }

  if (row.kind === "stash-fallback") {
    return (
      <StashFallbackRow
        count={row.stashes.length}
        top={top}
        rowHeight={item.size}
        graphColW={columnLayout.graphColW}
        columnLayout={columnLayout}
        nodeX={fallbackNodeX}
        dimmed={filtering}
      />
    );
  }

  return row.kind === "load-more" ? (
    <LoadMoreRow
      top={top}
      rowHeight={item.size}
      loading={loadingMoreHistory}
      onLoadMore={onLoadMore}
    />
  ) : null;
}
