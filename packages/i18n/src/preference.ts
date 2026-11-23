import { setLocale, type Locale } from "@kipivo/i18n/runtime";

export function setLocalePreference(locale: Locale): void {
  setLocale(locale, { reload: false });
}
