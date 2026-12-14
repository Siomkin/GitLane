import { useMemo, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { useUi } from "@/store/ui";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  type PopoverChangeEventDetails,
} from "@/components/ui/popover";
import {
  clusterItemKey,
  groupClusterSections,
  type ClusterItem,
} from "@/features/graph/refCluster";
import { ClusterItemPill } from "./ClusterItemPill";
import { DetachedHeadPill } from "./DetachedHeadPill";
import type { DetachedWorktreeAt } from "./useDetachedWorktrees";
import { WorktreePill } from "./WorktreePill";

const DISMISS_GUARD_REASONS = new Set<string>(["outside-press", "escape-key", "focus-out"]);

/** Clickable `+N` overflow trigger paired with a shadcn/ui (Base UI) popover
 * listing every ref and detached worktree on a commit, grouped into Branches,
 * Tags, and Worktrees. Also opens programmatically (anchored to `anchorRef`)
 * when a combined branch with too many remotes is split on a row with no `+N`
 * trigger. */
export function RefOverflowPopover({
  open,
  onOpenChange,
  expandedBase,
  onExpandedBaseChange,
  overflowCount,
  totalCount,
  anchorRef,
  isDetachedHead,
  items,
  detachedWorktrees,
  currentBranch,
  commitId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  expandedBase: string | null;
  onExpandedBaseChange: (base: string | null) => void;
  overflowCount: number;
  totalCount: number;
  anchorRef: RefObject<HTMLElement | null>;
  isDetachedHead: boolean;
  items: readonly ClusterItem[];
  detachedWorktrees: readonly DetachedWorktreeAt[];
  currentBranch: string | null;
  commitId: string;
}) {
  const { t } = useTranslation("graph");
  const triggerLabel = t("rows.refOverflow.triggerAriaLabel", { count: overflowCount });

  const handleOpenChange = (nextOpen: boolean, eventDetails: PopoverChangeEventDetails) => {
    // Right-clicking a pill inside the popover opens a global context menu
    // outside this DOM subtree; keep the popover open while that menu is active
    // so clicking menu items or pressing Escape closes the menu first.
    if (!nextOpen && DISMISS_GUARD_REASONS.has(eventDetails.reason) && useUi.getState().menu !== null) {
      eventDetails.cancel();
      return;
    }
    onOpenChange(nextOpen);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      {overflowCount > 0 && (
        <PopoverTrigger
          render={
            <button
              type="button"
              data-testid="ref-overflow-trigger"
              aria-label={triggerLabel}
              title={triggerLabel}
              className={cn(
                "flex h-[22px] shrink-0 cursor-pointer select-none items-center whitespace-nowrap rounded-md border px-1.5 font-mono text-[11px] font-semibold outline-none transition-colors",
                "border-[var(--chipBd)] bg-[var(--chip)] text-[var(--text2)] hover:border-[var(--border3)] hover:bg-[var(--btnHover)] hover:text-[var(--text)]",
                "focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
                "data-popup-open:border-[var(--accent)]/40 data-popup-open:bg-[var(--accent-soft)] data-popup-open:text-[var(--accent)]",
              )}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") e.stopPropagation();
              }}
            />
          }
        >
          +{overflowCount}
        </PopoverTrigger>
      )}
      <PopoverContent
        data-testid="ref-overflow-popover"
        anchor={overflowCount === 0 ? anchorRef : undefined}
        className="w-[304px] max-w-[calc(100vw-16px)] p-2.5"
        // Portals bubble synthetic events through the React tree to CommitRow;
        // isolate clicks, double-clicks, context menus, and keystrokes here so
        // interacting with the popover never selects the underlying row.
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <RefOverflowPopoverBody
          totalCount={totalCount}
          isDetachedHead={isDetachedHead}
          items={items}
          detachedWorktrees={detachedWorktrees}
          currentBranch={currentBranch}
          commitId={commitId}
          expandedBase={expandedBase}
          onToggleGroup={(base) => onExpandedBaseChange(expandedBase === base ? null : base)}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Deferred popover body: mounted by Base UI's Portal only while the popover is
 * open (and during its closing transition), so closed rows perform zero section
 * grouping and allocate no popover pill elements. */
function RefOverflowPopoverBody({
  totalCount,
  isDetachedHead,
  items,
  detachedWorktrees,
  currentBranch,
  commitId,
  expandedBase,
  onToggleGroup,
}: {
  totalCount: number;
  isDetachedHead: boolean;
  items: readonly ClusterItem[];
  detachedWorktrees: readonly DetachedWorktreeAt[];
  currentBranch: string | null;
  commitId: string;
  expandedBase: string | null;
  onToggleGroup: (base: string) => void;
}) {
  const { t } = useTranslation("graph");
  const sections = useMemo(
    () => groupClusterSections({ isDetachedHead, items, detachedWorktrees }),
    [isDetachedHead, items, detachedWorktrees],
  );
  const hasBranches = sections.hasDetachedHead || sections.branches.length > 0;
  const hasTags = sections.tags.length > 0;
  const hasWorktrees = sections.worktrees.length > 0;

  const renderItems = (sectionItems: readonly ClusterItem[]) =>
    sectionItems.map((it) => (
      <ClusterItemPill
        key={clusterItemKey(it)}
        item={it}
        currentBranch={currentBranch}
        commitId={commitId}
        expandedBase={expandedBase}
        onToggleGroup={onToggleGroup}
      />
    ));

  return (
    <>
      <PopoverHeader className="mb-2 flex-row items-center justify-between gap-2 border-b border-[var(--sep)] pb-2">
        <PopoverTitle className="text-[11px] font-semibold tracking-tight text-[var(--text)]">
          {t("rows.refOverflow.allRefs")}
        </PopoverTitle>
        <span className="inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full border border-[var(--chipBd)] bg-[var(--chip)] px-1.5 font-mono text-[10px] font-medium text-[var(--text3)]">
          {totalCount}
        </span>
      </PopoverHeader>
      <div
        data-testid="ref-overflow-popover-body"
        className="flex max-h-[260px] flex-col gap-3 overflow-y-auto pr-0.5"
      >
        {hasBranches && (
          <PopoverSection heading={t("rows.refOverflow.branches")}>
            {sections.hasDetachedHead && <DetachedHeadPill />}
            {renderItems(sections.branches)}
          </PopoverSection>
        )}
        {hasTags && (
          <PopoverSection heading={t("rows.refOverflow.tags")}>
            {renderItems(sections.tags)}
          </PopoverSection>
        )}
        {hasWorktrees && (
          <PopoverSection heading={t("rows.refOverflow.worktrees")}>
            {sections.worktrees.map((wt) => (
              <WorktreePill key={wt.path} wt={wt} />
            ))}
          </PopoverSection>
        )}
      </div>
    </>
  );
}

function PopoverSection({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text3)]">
        {heading}
      </h3>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </section>
  );
}
