import { useTranslation } from "react-i18next";
import type { SuggestItem } from "@/components/ui/SuggestInput";
import { SuggestInput } from "@/components/ui/SuggestInput";
import { CloseIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import {
  CHANGED_MODES,
  changedModeLabel,
  type ActiveFilterChip,
  type ChangedMode,
  type FormFields,
} from "./advancedSearchModel";
import { FieldLabel } from "./FieldLabel";
import { SearchField } from "./SearchField";
import { completeRevision } from "./searchSuggestions";
import { INPUT_CLASS } from "./styles";

export interface AdvancedHistorySearchFormProps {
  fields: FormFields;
  dateHints: { since: string; until: string };
  changedMode: ChangedMode;
  chips: ActiveFilterChip[];
  authorItems: SuggestItem[];
  pathItems: SuggestItem[];
  revisionItems: SuggestItem[];
  showSinceInvalid: boolean;
  showUntilInvalid: boolean;
  showDatesInvalid: boolean;
  loading: boolean;
  searchDisabled: boolean;
  onUpdate: (key: keyof FormFields, value: string) => void;
  onChangedModeChange: (mode: ChangedMode) => void;
  onDateKeyDown: (
    key: "since" | "until",
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => void;
  onDateFocus: (key: "since" | "until") => void;
  onDateBlur: () => void;
  onClearAll: () => void;
  onSearch: () => void;
}

export function AdvancedHistorySearchForm({
  fields,
  dateHints,
  changedMode,
  chips,
  authorItems,
  pathItems,
  revisionItems,
  showSinceInvalid,
  showUntilInvalid,
  showDatesInvalid,
  loading,
  searchDisabled,
  onUpdate,
  onChangedModeChange,
  onDateKeyDown,
  onDateFocus,
  onDateBlur,
  onClearAll,
  onSearch,
}: AdvancedHistorySearchFormProps) {
  const { t } = useTranslation("graph");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSearch();
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <SearchField
          label={t("advancedSearch.messageLabel")}
          placeholder={t("advancedSearch.messagePlaceholder")}
          value={fields.message}
          onChange={(value) => onUpdate("message", value)}
        />
        <label className="min-w-0">
          <FieldLabel>{t("advancedSearch.authorLabel")}</FieldLabel>
          <SuggestInput
            value={fields.author}
            onChange={(value) => onUpdate("author", value)}
            onPick={(value) => onUpdate("author", value)}
            items={authorItems}
            placeholder={t("advancedSearch.authorPlaceholder")}
            className={INPUT_CLASS}
            hintPlacement="inline"
          />
        </label>
        <label className="min-w-0">
          <FieldLabel>{t("advancedSearch.pathLabel")}</FieldLabel>
          <SuggestInput
            value={fields.path}
            onChange={(value) => onUpdate("path", value)}
            onPick={(value) => onUpdate("path", value)}
            items={pathItems}
            placeholder={t("advancedSearch.pathPlaceholder")}
            className={INPUT_CLASS}
          />
        </label>
        <label className="min-w-0">
          <FieldLabel>{t("advancedSearch.revisionLabel")}</FieldLabel>
          <SuggestInput
            value={fields.revision}
            onChange={(value) => onUpdate("revision", value)}
            onPick={(value) => onUpdate("revision", completeRevision(fields.revision, value))}
            items={revisionItems}
            placeholder={t("advancedSearch.revisionPlaceholder")}
            className={INPUT_CLASS}
          />
        </label>
        <label className="min-w-0">
          <FieldLabel
            trailing={
              <span
                role="radiogroup"
                aria-label={t("advancedSearch.changedModeAriaLabel")}
                className="flex gap-0.5"
              >
                {CHANGED_MODES.map((mode) => (
                  <button
                    key={mode.key}
                    type="button"
                    role="radio"
                    aria-checked={changedMode === mode.key}
                    onClick={() => onChangedModeChange(mode.key)}
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-medium leading-none transition-colors",
                      changedMode === mode.key
                        ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
                        : "text-neutral-400 hover:bg-black/5 dark:hover:bg-white/5",
                    )}
                  >
                    {changedModeLabel(mode.key)}
                  </button>
                ))}
              </span>
            }
          >
            {t("advancedSearch.changedCodeLabel")}
          </FieldLabel>
          <input
            value={fields.changed}
            onChange={(event) => onUpdate("changed", event.target.value)}
            placeholder={changedMode === "literal" ? "invoke(" : "invoke\\("}
            className={INPUT_CLASS}
          />
        </label>
        <div className="min-w-0">
          <FieldLabel>{t("advancedSearch.dateRangeLabel")}</FieldLabel>
          <div className="flex items-center gap-1.5">
            <input
              value={fields.since}
              onChange={(event) => onUpdate("since", event.target.value)}
              placeholder={dateHints.since}
              inputMode="numeric"
              aria-label={t("advancedSearch.sinceAriaLabel")}
              aria-invalid={showSinceInvalid || undefined}
              onKeyDown={(event) => onDateKeyDown("since", event)}
              onFocus={() => onDateFocus("since")}
              onBlur={onDateBlur}
              className={cn(
                INPUT_CLASS,
                showSinceInvalid && "border-red-400 focus:border-red-400 dark:border-red-500/70",
              )}
            />
            <span className="text-[10px] text-neutral-400">{t("advancedSearch.dateTo")}</span>
            <input
              value={fields.until}
              onChange={(event) => onUpdate("until", event.target.value)}
              placeholder={dateHints.until}
              inputMode="numeric"
              aria-label={t("advancedSearch.untilAriaLabel")}
              aria-invalid={showUntilInvalid || undefined}
              onKeyDown={(event) => onDateKeyDown("until", event)}
              onFocus={() => onDateFocus("until")}
              onBlur={onDateBlur}
              className={cn(
                INPUT_CLASS,
                showUntilInvalid && "border-red-400 focus:border-red-400 dark:border-red-500/70",
              )}
            />
          </div>
        </div>
      </div>
      {chips.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--accent-soft)] py-0.5 pl-2 pr-1 text-[11px] font-medium text-[color:var(--accent)]"
            >
              <span className="truncate">{chip.label}</span>
              <button
                type="button"
                onClick={() => onUpdate(chip.key, "")}
                aria-label={t("advancedSearch.removeFilterAriaLabel", { label: chip.label })}
                className="grid h-4 w-4 shrink-0 place-items-center rounded-full hover:bg-black/10 dark:hover:bg-white/10"
              >
                <CloseIcon className="h-3 w-3" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={onClearAll}
            className="ml-0.5 text-[11px] font-medium text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
          >
            {t("advancedSearch.clearAll")}
          </button>
        </div>
      )}
      <div className="mt-2 flex items-center justify-between gap-2">
        <span
          className={cn(
            "text-[10px]",
            showDatesInvalid ? "text-red-500 dark:text-red-400" : "text-neutral-400",
          )}
        >
          {showDatesInvalid
            ? t("advancedSearch.dateFormatError", { example: dateHints.since })
            : t("advancedSearch.combineHint")}
        </span>
        <button
          type="submit"
          disabled={searchDisabled}
          className="h-7 rounded-md bg-[var(--accent)] px-3 text-[11px] font-semibold text-white disabled:opacity-50"
        >
          {loading ? t("advancedSearch.searching") : t("advancedSearch.searchRepository")}
        </button>
      </div>
    </form>
  );
}
