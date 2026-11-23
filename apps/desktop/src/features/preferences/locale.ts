import { createLocale } from "@kipivo/i18n";
import {
  baseLocale,
  extractLocaleFromNavigator,
  toLocale,
  type Locale,
} from "@kipivo/i18n/runtime";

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

export const { LocaleProvider, useLocale, useSetLocale } = createLocale({
  getLocale: readLocale,
  setLocale(locale) {
    try {
      localStorage.setItem(storageKey, locale);
    } catch {
      // Keep the selected language for the current window.
    }
  },
});
