import { useTranslation } from "react-i18next";
import type { HistorySearchPage } from "@/lib/api";
import { SearchResultsList } from "@/features/graph/history-search/SearchResultsList";
import { ADVANCED_SEARCH_LIMIT } from "./advancedSearchModel";

export interface AdvancedHistorySearchResultsProps {
  error: string | null;
  page: HistorySearchPage | null;
  revealing: string | null;
  onReveal: (id: string) => void;
}

export function AdvancedHistorySearchResults({
  error,
  page,
  revealing,
  onReveal,
}: AdvancedHistorySearchResultsProps) {
  const { t } = useTranslation("graph");
  return (
    <>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {page && (
        <div className="mt-3">
          <SearchResultsList
            results={page.results}
            onSelect={onReveal}
            busyId={revealing}
            truncated={page.truncated}
            truncatedLabel={
              page.workTruncated
                ? t("advancedSearch.partialResults")
                : t("searchResults.showingFirst", { count: ADVANCED_SEARCH_LIMIT })
            }
            emptyLabel={page.workTruncated ? t("advancedSearch.noMatchesScanned") : undefined}
          />
        </div>
      )}
    </>
  );
}
