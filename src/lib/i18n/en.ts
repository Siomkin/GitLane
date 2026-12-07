import common from "./locales/en/common.json";
import chrome from "./locales/en/chrome.json";
import settings from "./locales/en/settings.json";
import onboarding from "./locales/en/onboarding.json";
import navigation from "./locales/en/navigation.json";
import graph from "./locales/en/graph.json";
import changes from "./locales/en/changes.json";
import review from "./locales/en/review.json";
import conflicts from "./locales/en/conflicts.json";
import pulls from "./locales/en/pulls.json";
import terminal from "./locales/en/terminal.json";
import errors from "./locales/en/errors.json";

export const en = {
  common,
  chrome,
  settings,
  onboarding,
  navigation,
  graph,
  changes,
  review,
  conflicts,
  pulls,
  terminal,
  errors,
} as const;

export type I18nNamespace = keyof typeof en;

export const I18N_NAMESPACES = Object.keys(en) as readonly I18nNamespace[];

export type LocaleCatalog = Record<I18nNamespace, Record<string, unknown>>;
