import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { MenuCheckboxItem, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { CheckIcon, RestoreIcon } from "@/components/ui/icons";
import {
  GRAPH_COLUMN_ORDER,
  GraphColumnId,
  canToggleGraphColumn,
  isDefaultGraphColumnPrefs,
  useUi,
} from "@/store/ui";

/** Shared multi-toggle checklist for commit-history columns. Used by both the
 * toolbar Columns popover and the header right-click context menu so labels,
 * ordering, last-column guard, and reset behavior never diverge. */
export function GraphColumnsChecklist({
  variant = "menu",
}: {
  variant?: "popover" | "menu";
}) {
  const { t } = useTranslation("graph");
  const graphColumns = useUi((s) => s.graphColumns);
  const graphColumnWidths = useUi((s) => s.graphColumnWidths);
  const graphDateShowTime = useUi((s) => s.graphDateShowTime);
  const toggleGraphColumn = useUi((s) => s.toggleGraphColumn);
  const toggleGraphDateShowTime = useUi((s) => s.toggleGraphDateShowTime);
  const resetGraphColumns = useUi((s) => s.resetGraphColumns);
  const isDefault = isDefaultGraphColumnPrefs(
    graphColumns,
    graphColumnWidths,
    graphDateShowTime,
  );

  return (
    <div className="w-[220px] select-none p-1.5">
      <div className="flex items-center justify-between px-2 pb-1.5 pt-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
          {t("columns.heading")}
        </span>
        {variant === "popover" && (
          <MenuItem
            closeOnClick={false}
            disabled={isDefault}
            onClick={resetGraphColumns}
            className={cn(
              "rounded px-1 text-[11px] font-medium transition-colors",
              isDefault
                ? "cursor-default text-neutral-300 dark:text-neutral-600"
                : "text-[color:var(--accent)] data-highlighted:underline",
            )}
          >
            {t("columns.reset")}
          </MenuItem>
        )}
      </div>

      <div className="flex flex-col gap-0.5">
        {GRAPH_COLUMN_ORDER.map((id) => {
          const checked = graphColumns[id];
          const toggleable = canToggleGraphColumn(graphColumns, id);
          return (
            <Fragment key={id}>
              <MenuCheckboxItem
                checked={checked}
                disabled={!toggleable}
                onCheckedChange={() => toggleGraphColumn(id)}
                className={cn(
                  "flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-left text-[12.5px] transition-colors",
                  toggleable
                    ? "text-neutral-700 data-highlighted:bg-black/5 dark:text-neutral-200 dark:data-highlighted:bg-white/5"
                    : "cursor-not-allowed text-neutral-400 dark:text-neutral-500 data-highlighted:bg-black/[0.03] dark:data-highlighted:bg-white/[0.03]",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid h-[15px] w-[15px] shrink-0 place-items-center rounded-[4px] border transition-colors",
                    checked
                      ? "border-[color:var(--accent)] bg-[var(--accent)] text-white"
                      : "border-black/20 dark:border-white/20",
                    !toggleable && "opacity-50",
                  )}
                >
                  {checked && <CheckIcon className="h-2.5 w-2.5" />}
                </span>
                <span className="truncate">{t(`columns.labels.${id}`)}</span>
              </MenuCheckboxItem>
              {id === GraphColumnId.Date && (
                <MenuCheckboxItem
                  checked={graphDateShowTime}
                  disabled={!graphColumns.date}
                  onCheckedChange={toggleGraphDateShowTime}
                  className={cn(
                    "flex h-6 w-full items-center gap-2 rounded-md pl-7 pr-2 text-left text-[12px] transition-colors",
                    graphColumns.date
                      ? "text-neutral-600 data-highlighted:bg-black/5 dark:text-neutral-300 dark:data-highlighted:bg-white/5"
                      : "cursor-not-allowed text-neutral-400 dark:text-neutral-500 data-highlighted:bg-black/[0.03] dark:data-highlighted:bg-white/[0.03]",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid h-[14px] w-[14px] shrink-0 place-items-center rounded-[4px] border transition-colors",
                      graphDateShowTime
                        ? "border-[color:var(--accent)] bg-[var(--accent)] text-white"
                        : "border-black/20 dark:border-white/20",
                      !graphColumns.date && "opacity-50",
                    )}
                  >
                    {graphDateShowTime && <CheckIcon className="h-2.5 w-2.5" />}
                  </span>
                  <span className="truncate">{t("columns.showTime")}</span>
                </MenuCheckboxItem>
              )}
            </Fragment>
          );
        })}
      </div>

      {variant === "popover" ? (
        <p className="mt-1.5 border-t border-black/5 px-2 pb-0.5 pt-1.5 text-[10.5px] leading-snug text-neutral-400 dark:border-white/5">
          {t("columns.rightClickHint")}
        </p>
      ) : (
        <>
          <MenuSeparator className="my-1.5" />
          <MenuItem
            closeOnClick={false}
            disabled={isDefault}
            onClick={resetGraphColumns}
            className={cn(
              "flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-left text-[12.5px] transition-colors",
              isDefault
                ? "cursor-default text-neutral-400 dark:text-neutral-500 data-highlighted:bg-black/[0.03] dark:data-highlighted:bg-white/[0.03]"
                : "text-neutral-700 data-highlighted:bg-black/5 dark:text-neutral-200 dark:data-highlighted:bg-white/5",
            )}
          >
            <RestoreIcon className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
            <span>{t("columns.resetToDefault")}</span>
          </MenuItem>
        </>
      )}
    </div>
  );
}
