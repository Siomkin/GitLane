import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import {
  FileListSort,
  FileListView,
  StagingGroupBy,
  StagingOrder,
  TrackedOrder,
  focusRing,
} from "@/lib/ui";
import { CheckIcon, SlidersIcon } from "@/components/ui/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { POPUP_TOKEN_SURFACE } from "@/components/ui/popup";

const segBtn = (active: boolean) =>
  cn(
    "min-h-6 flex-1 cursor-pointer rounded-md px-2 py-0.5 text-center text-[12px] leading-tight transition-colors disabled:cursor-not-allowed",
    focusRing,
    active
      ? "bg-white font-medium text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
      : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200",
  );

const sectionLabel = "mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-400";

type WorkingDisplayBaseProps = {
  view: FileListView;
  sort: FileListSort;
  onViewChange: (view: FileListView) => void;
  onSortChange: (sort: FileListSort) => void;
};

type WorkingDisplayGroupingProps = {
  showGrouping: boolean;
  groupBy: StagingGroupBy;
  stagingOrder: StagingOrder;
  trackedOrder: TrackedOrder;
  onGroupByChange: (groupBy: StagingGroupBy) => void;
  onStagingOrderChange: (order: StagingOrder) => void;
  onTrackedOrderChange: (order: TrackedOrder) => void;
};

export type WorkingDisplayPopoverProps =
  | (WorkingDisplayBaseProps & { showGrouping?: false })
  | (WorkingDisplayBaseProps & WorkingDisplayGroupingProps);

/** Inline display options popover for file-list inspectors: layout (`List` |
 * `Tree`), sort order (`Path` | `Name`, List view only), and when grouping is
 * enabled in Working Changes' Staging-area view, grouping (`Staged & Unstaged`
 * | `Tracked & Untracked`) and adaptive section order. */
export function WorkingDisplayPopover(props: WorkingDisplayPopoverProps) {
  const { view, sort, onViewChange, onSortChange } = props;
  const { t } = useTranslation("changes");
  const isTree = view === FileListView.Tree;
  const activeViewLabel = isTree ? t("displayPopover.tree") : t("displayPopover.list");
  const sortDisabledTitle = isTree ? t("displayPopover.sortDisabledInTree") : undefined;

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={t("displayPopover.triggerAria", { view: activeViewLabel })}
            className={cn(
              "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-[12px] font-medium transition-colors",
              "border-black/10 bg-black/[0.02] text-neutral-700 hover:bg-black/[0.05]",
              "dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-200 dark:hover:bg-white/[0.07]",
              "data-popup-open:border-[color:var(--accent)]/40 data-popup-open:bg-[var(--accent-soft)] data-popup-open:text-[color:var(--accent)]",
              "dark:data-popup-open:border-[color:var(--accent)]/40 dark:data-popup-open:bg-[var(--accent-soft)] dark:data-popup-open:text-[color:var(--accent)]",
              focusRing,
            )}
          />
        }
      >
        <span>{activeViewLabel}</span>
        <SlidersIcon className="h-3 w-3 shrink-0" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        className={cn(POPUP_TOKEN_SURFACE, "w-max min-w-[256px] max-w-[min(360px,calc(100vw-16px))] p-3")}
      >
        <div className="flex flex-col gap-3">
          <div>
            <div className={sectionLabel}>{t("displayPopover.view")}</div>
            <div
              role="group"
              aria-label={t("displayPopover.view")}
              className="flex rounded-lg bg-black/[0.06] p-0.5 dark:bg-white/[0.06]"
            >
              <button
                type="button"
                aria-pressed={!isTree}
                className={segBtn(!isTree)}
                onClick={() => onViewChange(FileListView.Path)}
              >
                {t("displayPopover.list")}
              </button>
              <button
                type="button"
                aria-pressed={isTree}
                className={segBtn(isTree)}
                onClick={() => onViewChange(FileListView.Tree)}
              >
                {t("displayPopover.tree")}
              </button>
            </div>
          </div>

          <div className={cn(isTree && "opacity-50")} title={sortDisabledTitle}>
            <div className={sectionLabel}>{t("displayPopover.sortBy")}</div>
            <div
              role="group"
              aria-label={t("displayPopover.sortBy")}
              className="flex rounded-lg bg-black/[0.06] p-0.5 dark:bg-white/[0.06]"
            >
              <button
                type="button"
                disabled={isTree}
                title={sortDisabledTitle}
                aria-pressed={sort === FileListSort.Path}
                className={segBtn(sort === FileListSort.Path)}
                onClick={() => onSortChange(FileListSort.Path)}
              >
                {t("displayPopover.sortPath")}
              </button>
              <button
                type="button"
                disabled={isTree}
                title={sortDisabledTitle}
                aria-pressed={sort === FileListSort.Name}
                className={segBtn(sort === FileListSort.Name)}
                onClick={() => onSortChange(FileListSort.Name)}
              >
                {t("displayPopover.sortName")}
              </button>
            </div>
          </div>

          {props.showGrouping && (
            <>
              <div className="border-t border-black/10 dark:border-white/10" />

              <div>
                <div className={sectionLabel}>{t("displayPopover.groupBy")}</div>
                <div
                  role="group"
                  aria-label={t("displayPopover.groupBy")}
                  className="flex flex-col gap-0.5"
                >
                  {(
                    [
                      [StagingGroupBy.StagedUnstaged, t("displayPopover.groupStagedUnstaged")],
                      [StagingGroupBy.TrackedUntracked, t("displayPopover.groupTrackedUntracked")],
                    ] as const
                  ).map(([value, label]) => {
                    const selected = props.groupBy === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={selected}
                        className={cn(
                          "flex min-h-7 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[12px] leading-tight transition-colors",
                          selected
                            ? "bg-black/[0.05] font-medium text-neutral-900 dark:bg-white/[0.08] dark:text-neutral-100"
                            : "text-neutral-600 hover:bg-black/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.05]",
                          focusRing,
                        )}
                        onClick={() => props.onGroupByChange(value)}
                      >
                        <span>{label}</span>
                        {selected && (
                          <CheckIcon className="h-3.5 w-3.5 shrink-0 text-[color:var(--accent)]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className={sectionLabel}>{t("displayPopover.order")}</div>
                <div
                  role="group"
                  aria-label={t("displayPopover.order")}
                  className="flex rounded-lg bg-black/[0.06] p-0.5 dark:bg-white/[0.06]"
                >
                  {props.groupBy === StagingGroupBy.TrackedUntracked ? (
                    <>
                      <button
                        type="button"
                        aria-pressed={props.trackedOrder === TrackedOrder.TrackedFirst}
                        className={segBtn(props.trackedOrder === TrackedOrder.TrackedFirst)}
                        onClick={() => props.onTrackedOrderChange(TrackedOrder.TrackedFirst)}
                      >
                        {t("displayPopover.trackedFirst")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={props.trackedOrder === TrackedOrder.UntrackedFirst}
                        className={segBtn(props.trackedOrder === TrackedOrder.UntrackedFirst)}
                        onClick={() => props.onTrackedOrderChange(TrackedOrder.UntrackedFirst)}
                      >
                        {t("displayPopover.untrackedFirst")}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        aria-pressed={props.stagingOrder === StagingOrder.UnstagedFirst}
                        className={segBtn(props.stagingOrder === StagingOrder.UnstagedFirst)}
                        onClick={() => props.onStagingOrderChange(StagingOrder.UnstagedFirst)}
                      >
                        {t("displayPopover.unstagedFirst")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={props.stagingOrder === StagingOrder.StagedFirst}
                        className={segBtn(props.stagingOrder === StagingOrder.StagedFirst)}
                        onClick={() => props.onStagingOrderChange(StagingOrder.StagedFirst)}
                      >
                        {t("displayPopover.stagedFirst")}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
