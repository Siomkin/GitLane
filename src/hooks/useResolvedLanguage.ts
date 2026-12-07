// Resolves the stored language preference to a concrete `SupportedLocale`,
// re-rendering when the user changes the preference OR (for `"system"`) when
// the OS/browser emits a `"languagechange"` event.
//
// A single module-level `"languagechange"` listener is shared by every caller
// (mirroring `useResolvedTheme.ts`), so subscribing is a `Set` insert and
// `getSnapshot` returns a referentially stable primitive locale string.

import { useEffect, useSyncExternalStore } from "react";

import {
  DEFAULT_LOCALE,
  applyLocale,
  isSupportedLocale,
  resolveLocale,
  type SupportedLocale,
} from "@/lib/i18n";
import { useUi } from "@/store/ui";

const listeners = new Set<() => void>();

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("languagechange", () => {
    for (const notify of listeners) notify();
  });
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

function getSnapshot(): SupportedLocale {
  return resolveLocale("system");
}

function getServerSnapshot(): SupportedLocale {
  return DEFAULT_LOCALE;
}

export function useResolvedLanguage(): SupportedLocale {
  const preference = useUi((s) => s.language);
  const systemLocale = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return isSupportedLocale(preference) ? preference : systemLocale;
}

/**
 * Mount once at the application root (`Root.tsx`) to keep the active `i18next`
 * locale and `<html lang>` synchronized with the resolved language preference.
 */
export function useLanguageSync(): void {
  const resolved = useResolvedLanguage();
  useEffect(() => {
    void applyLocale(resolved);
  }, [resolved]);
}
