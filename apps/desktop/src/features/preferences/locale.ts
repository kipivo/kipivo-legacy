import { createLocale } from "@kipivo/i18n";
import {
  baseLocale,
  extractLocaleFromNavigator,
  toLocale,
  type Locale,
} from "@kipivo/i18n/runtime";
import { useEffect } from "react";

const storageKey = "kipivo-locale";

function readLocale(): Locale {
  try {
    const stored = toLocale(localStorage.getItem(storageKey) ?? undefined);
    if (stored) return stored;
  } catch {
    // The WebView can still use the system language if storage is unavailable.
  }
  return extractLocaleFromNavigator() ?? baseLocale;
}

export const { LocaleProvider, useLocale } = createLocale({
  getLocale: readLocale,
  setLocale(locale) {
    try {
      localStorage.setItem(storageKey, locale);
    } catch {
      // Keep the selected language for the current window.
    }
  },
});

export function useSyncWindowLocale(setLocale: (locale: Locale) => void) {
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === storageKey) setLocale(readLocale());
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [setLocale]);
}
