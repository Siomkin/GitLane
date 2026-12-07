// General settings: appearance, graph presentation, and the background-fetch
// cadence. All state lives in the UI store; the swatch control is a one-off
// used only here, so it stays co-located (the segmented control is shared).
// (Software update lives in the About panel.)

import { useTranslation } from "react-i18next";

import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import {
  AUTO_FETCH_MINUTES,
  NavViewMode,
  sanitizeAutoFetchMinutes,
  sanitizeNavViewMode,
  useUi,
  type AutoFetchMinutes,
  type Density,
  type LanguagePreference,
  type Theme,
} from "@/store/ui";
import { ACCENTS, accentLabel, type AccentColor } from "@/lib/accent";
import { LOCALE_METADATA, sanitizeLanguagePreference } from "@/lib/i18n";
import { Select } from "@/components/ui/Select";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";
import { SectionLabel, SettingsSwitch } from "./controls";

const THEME_VALUES: readonly Theme[] = ["dark", "light", "system"];
const DENSITY_VALUES: readonly Density[] = ["Comfortable", "Compact"];
const NAV_VIEW_MODE_VALUES: readonly NavViewMode[] = [NavViewMode.Tree, NavViewMode.Flat];
const GENERAL_SELECT_CLS = cn(
  "h-8 rounded-lg border border-black/10 bg-black/[0.02] pl-2.5 text-xs text-neutral-800 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-100",
  focusRing,
);

function AccentSwatches({
  value,
  onChange,
}: {
  value: AccentColor;
  onChange: (value: AccentColor) => void;
}) {
  useTranslation("common");
  return (
    <div className="flex flex-wrap gap-2.5">
      {ACCENTS.map((accent) => {
        const selected = value === accent.id;
        const label = accentLabel(accent.id);
        return (
          <button
            key={accent.id}
            type="button"
            onClick={() => onChange(accent.id)}
            title={label}
            aria-label={label}
            aria-pressed={selected}
            className={cn(
              "grid h-7 w-7 place-items-center rounded-full text-white ring-offset-2 transition ring-offset-white focus:outline-none focus-visible:ring-2 dark:ring-offset-neutral-800",
              selected ? "ring-2" : "ring-0 hover:scale-110",
            )}
            style={{ backgroundColor: accent.hex, ...({ "--tw-ring-color": accent.hex } as React.CSSProperties) }}
          >
            {selected && (
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={3.2}>
                <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function GeneralPanel() {
  const { t } = useTranslation("settings");
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const accent = useUi((s) => s.accent);
  const setAccent = useUi((s) => s.setAccent);
  const density = useUi((s) => s.density);
  const setDensity = useUi((s) => s.setDensity);
  const language = useUi((s) => sanitizeLanguagePreference(s.language));
  const setLanguage = useUi((s) => s.setLanguage);
  const showCommitNodeIcons = useUi((s) => s.showCommitNodeIcons);
  const setShowCommitNodeIcons = useUi((s) => s.setShowCommitNodeIcons);
  const navViewMode = useUi((s) => sanitizeNavViewMode(s.navViewMode));
  const setNavViewMode = useUi((s) => s.setNavViewMode);
  const autoFetchEnabled = useUi((s) => s.autoFetchEnabled);
  const setAutoFetchEnabled = useUi((s) => s.setAutoFetchEnabled);
  const autoFetchMinutes = useUi((s) => sanitizeAutoFetchMinutes(s.autoFetchMinutes));
  const setAutoFetchMinutes = useUi((s) => s.setAutoFetchMinutes);

  const themeOptions: SegmentedOption<Theme>[] = THEME_VALUES.map((value) => ({
    value,
    label: t(`general.appearance.${value}`),
  }));
  const densityOptions: SegmentedOption<Density>[] = DENSITY_VALUES.map((value) => ({
    value,
    label: t(`general.density.${value}`),
  }));
  const navViewModeOptions: SegmentedOption<NavViewMode>[] = NAV_VIEW_MODE_VALUES.map((value) => ({
    value,
    label: t(`general.navigator.${value}`),
  }));

  return (
    <>
      <div className="mb-1 text-[19px] font-bold text-neutral-800 dark:text-neutral-100">
        {t("general.title")}
      </div>
      <div className="mb-[26px] text-[13px] text-neutral-500 dark:text-neutral-400">
        {t("general.subtitle")}
      </div>
      <div className="mb-6">
        <SectionLabel>{t("general.appearance.section")}</SectionLabel>
        <SegmentedControl
          value={theme}
          options={themeOptions}
          onChange={setTheme}
          ariaLabel={t("general.appearance.ariaLabel")}
          className="max-w-[320px]"
        />
      </div>
      <div className="mb-6">
        <SectionLabel>{t("general.accent.section")}</SectionLabel>
        <AccentSwatches value={accent} onChange={setAccent} />
      </div>
      <div className="mb-6">
        <SectionLabel>{t("general.density.section")}</SectionLabel>
        <SegmentedControl
          value={density}
          options={densityOptions}
          onChange={setDensity}
          ariaLabel={t("general.density.ariaLabel")}
          className="max-w-[320px]"
        />
      </div>
      <div className="mb-6">
        <SectionLabel>{t("general.language.section")}</SectionLabel>
        <div className="max-w-[420px] rounded-xl border border-black/10 p-3 dark:border-white/10">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
                {t("general.language.label")}
              </div>
              <div className="mt-0.5 text-[11.5px] text-neutral-400">
                {t("general.language.description")}
              </div>
            </div>
            <Select
              aria-label={t("general.language.label")}
              value={language}
              onChange={(event) => setLanguage(sanitizeLanguagePreference(event.target.value) as LanguagePreference)}
              className={GENERAL_SELECT_CLS}
            >
              <option value="system" className="dark:bg-neutral-900">
                {t("general.language.system")}
              </option>
              {LOCALE_METADATA.map((entry) => (
                <option key={entry.code} value={entry.code} className="dark:bg-neutral-900">
                  {entry.nativeName}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>
      <div className="mb-6">
        <SectionLabel>{t("general.commitNodes.section")}</SectionLabel>
        <div className="flex max-w-[420px] items-center justify-between gap-4 rounded-xl border border-black/10 p-3 dark:border-white/10">
          <div>
            <div className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
              {t("general.commitNodes.title")}
            </div>
            <div className="mt-0.5 text-[11.5px] text-neutral-400">
              {t("general.commitNodes.description")}
            </div>
          </div>
          <SettingsSwitch
            checked={showCommitNodeIcons}
            ariaLabel={t("general.commitNodes.ariaLabel")}
            onChange={setShowCommitNodeIcons}
          />
        </div>
      </div>
      <div className="mb-6">
        <SectionLabel>{t("general.navigator.section")}</SectionLabel>
        <SegmentedControl
          value={navViewMode}
          options={navViewModeOptions}
          onChange={setNavViewMode}
          ariaLabel={t("general.navigator.ariaLabel")}
          className="max-w-[320px]"
        />
      </div>
      <div>
        <SectionLabel>{t("general.backgroundFetch.section")}</SectionLabel>
        <div className="max-w-[420px] rounded-xl border border-black/10 p-3 dark:border-white/10">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
                {t("general.backgroundFetch.title")}
              </div>
              <div className="mt-0.5 text-[11.5px] text-neutral-400">
                {t("general.backgroundFetch.description")}
              </div>
            </div>
            <SettingsSwitch
              checked={autoFetchEnabled}
              ariaLabel={t("general.backgroundFetch.title")}
              onChange={setAutoFetchEnabled}
            />
          </div>
          <div className="mt-3 flex items-center justify-between gap-4">
            <div className="text-[12.5px] text-neutral-600 dark:text-neutral-300">
              {t("general.backgroundFetch.interval")}
            </div>
            <Select
              aria-label={t("general.backgroundFetch.intervalAria")}
              value={autoFetchMinutes}
              disabled={!autoFetchEnabled}
              onChange={(event) => setAutoFetchMinutes(Number(event.target.value) as AutoFetchMinutes)}
              className={GENERAL_SELECT_CLS}
            >
              {AUTO_FETCH_MINUTES.map((m) => (
                <option key={m} value={m} className="dark:bg-neutral-900">
                  {m === 60
                    ? t("general.backgroundFetch.everyHour")
                    : t("general.backgroundFetch.everyMinutes", { count: m })}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>
    </>
  );
}
