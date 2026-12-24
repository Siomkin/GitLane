import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { ChangesView, StagingGroupBy, focusRing } from "@/lib/ui";
import { selectFileGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { ChangeSource, type SelectedFile } from "@/store/repo/types";
import { useUi } from "@/store/ui";

/** Unstaged | Staged strip under the review header. The Tracked & Untracked
 * grouping lists a partially staged file once, so this is how its other side is
 * reached; everywhere else it renders nothing. */
export function DiffSideSwitcher({ file }: { file: SelectedFile | null }) {
  const { t } = useTranslation("review");
  const partiallyStaged = useRepo(
    ({ changes }) =>
      changes.unstaged.some((f) => f.path === file?.path) && changes.staged.some((f) => f.path === file?.path),
  );
  const listedOnce = useUi(
    (state) => state.changesView !== ChangesView.Include && state.stagingGroupBy === StagingGroupBy.TrackedUntracked,
  );
  if (!file || file.source === ChangeSource.Commit || !partiallyStaged || !listedOnce) return null;

  return (
    <div className="flex h-8 flex-none items-center border-b border-black/5 px-4 dark:border-white/5">
      <div
        role="group"
        aria-label={t("diffSide.switcherAria")}
        className="flex rounded-lg bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.06]"
      >
        {(
          [
            [ChangeSource.Unstaged, t("diffSide.unstaged")],
            [ChangeSource.Staged, t("diffSide.staged")],
          ] as const
        ).map(([side, label]) => {
          const active = file.source === side;
          return (
            <button
              key={side}
              type="button"
              aria-pressed={active}
              onClick={() => {
                if (!active) void selectFileGuarded(file.path, side);
              }}
              className={cn(
                "h-6 cursor-pointer rounded-md px-2.5 transition-colors",
                focusRing,
                active
                  ? "bg-white font-medium text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
                  : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
