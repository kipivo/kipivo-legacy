import { readLocalePreference, setAutoPreference } from "@kipivo/i18n/preference";
import { isLocale, type Locale } from "@kipivo/i18n/runtime";
import { LanguageSelect as SharedLanguageSelect } from "@kipivo/ui/components/language-select";
import { useRouter } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { useLocale, useSetLocale } from "./locale";

const noSubscription = () => () => {};

/** Web keeps the preference in the cookie marker; the shared menu only renders it. */
export function LanguageSelect() {
  const locale = useLocale();
  const setLocale = useSetLocale();
  const router = useRouter();
  // The server can only render the resolved locale; the marker decides "automatic".
  const preference = useSyncExternalStore(noSubscription, readLocalePreference, () => locale);
  const value = isLocale(preference) ? preference : "auto";

  function change(next: Locale | "auto") {
    if (next === "auto") {
      setAutoPreference();
      window.location.reload();
      return;
    }
    setLocale(next);
    // Route head (titles) is derived outside the React tree, so refresh matches.
    void router.invalidate();
  }

  return <SharedLanguageSelect value={value} locale={locale} onSelect={change} />;
}
