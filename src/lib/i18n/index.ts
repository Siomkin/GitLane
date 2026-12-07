import "./types";

export {
  DEFAULT_LOCALE,
  LOCALE_METADATA,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  resolveLocale,
  sanitizeLanguagePreference,
  type LanguagePreference,
  type LocaleMetadata,
  type SupportedLocale,
} from "./locales";
export { I18N_NAMESPACES, en, type I18nNamespace, type LocaleCatalog } from "./en";
export { LOCALE_LOADERS, loadLocaleCatalog, type LazyLocale, type LocaleLoader } from "./loaders";
export {
  applyLocale,
  getActiveLocale,
  i18n,
  localized,
  resetToDefaultLocale,
  resolveText,
  t,
  type LocalizedText,
  type NamespacedKey,
  type ResolvableText,
} from "./instance";
export {
  DATE_FORMAT_PRESETS,
  formatDate,
  formatNumber,
  formatUnixDate,
  getCustomDateTimeFormatter,
  getDateTimeFormatter,
  getNumberFormatter,
  type DateFormatPreset,
} from "./format";
export { localizePreviewLine } from "./previewLines";
