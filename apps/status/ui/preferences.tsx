import type { Locale } from "@kipivo/i18n/runtime";
import { LanguageSelect } from "@kipivo/ui/components/language-select";
import { ThemeProvider, ThemeSwitch } from "@kipivo/ui/components/theme-provider";
import { createRoot } from "react-dom/client";
import "./preferences.css";

export function renderPreferences(
  container: HTMLElement,
  initialLocale: Locale,
  onSelect: (locale: Locale) => void,
) {
  const root = createRoot(container);

  function updateLocale(locale: Locale) {
    root.render(
      <ThemeProvider defaultPreference="system">
        <LanguageSelect locale={locale} onSelect={onSelect} />
        <ThemeSwitch locale={locale} />
      </ThemeProvider>,
    );
  }

  updateLocale(initialLocale);
  return updateLocale;
}
