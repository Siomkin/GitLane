import { Trans, useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useUi } from "@/store/ui";
import { PlusIcon, SearchIcon } from "@/components/ui/icons";
import { NavCategory } from "./refs";

/** Centered empty state for the navigator list pane: names what didn't match
 * (or that the category has nothing yet), and — in a branch context with a
 * query — offers to create a branch named after the query, opening the
 * existing create-branch dialog prefilled (branches from HEAD). */
export function NavEmptyState({
  category,
  query,
  canCreate,
}: {
  category: NavCategory;
  query: string;
  /** Offer the "Create branch <query>" action (branches/All with a query). */
  canCreate: boolean;
}) {
  const { t } = useTranslation("navigation");
  const closeNav = useUi((s) => s.closeNav);
  const openCreateBranchNamed = useUi((s) => s.openCreateBranchNamed);
  const openRepoSettings = useUi((s) => s.openRepoSettings);
  return (
    <div className="flex h-full min-h-[300px] flex-col items-center justify-center px-5 text-center">
      <SearchIcon className="h-9 w-9 text-neutral-300 dark:text-neutral-600" strokeWidth="1.5" />
      <p className="mt-3 text-[13px] text-neutral-500 dark:text-neutral-400">
        {query !== "" ? (
          <Trans
            t={t}
            i18nKey={`navigator.emptyMatch.${category}`}
            values={{ query }}
            components={{ query: <span className="text-neutral-700 dark:text-neutral-200" /> }}
          />
        ) : (
          t(`navigator.emptyCategory.${category}`)
        )}
      </p>
      {canCreate && query !== "" && (
        <button
          type="button"
          className="mt-4 flex h-8 items-center gap-2 rounded-lg bg-[var(--accent)] px-3 text-[13px] font-medium text-white"
          onClick={() => {
            closeNav();
            openCreateBranchNamed(query);
          }}
        >
          <PlusIcon className="h-3.5 w-3.5" strokeWidth="2" />
          <Trans
            t={t}
            i18nKey="navigator.createBranchNamed"
            values={{ query }}
            components={{ query: <span className="opacity-90" /> }}
          />
        </button>
      )}
      {category === NavCategory.Remotes && query === "" && (
        <button
          type="button"
          className={cn(
            "mt-4 flex h-8 items-center gap-2 rounded-lg bg-[var(--accent)] px-3 text-[13px] font-medium text-white",
            focusRing,
          )}
          onClick={() => openRepoSettings("remotes", { kind: "add" })}
        >
          <PlusIcon className="h-3.5 w-3.5" strokeWidth="2" />
          {t("navigator.addRemote")}
        </button>
      )}
    </div>
  );
}
