import type { Locale } from "@kipivo/i18n/runtime";
import { LanguageSelect as SharedLanguageSelect } from "@kipivo/ui/components/language-select";
import { useRouter } from "@tanstack/react-router";
import { useLocale, useSetLocale } from "@/store/locale";

export function LanguageSelect() {
  const locale = useLocale();
  const setLocale = useSetLocale();
  const router = useRouter();

  function change(next: Locale) {
    setLocale(next);
    // Route head (titles) is derived outside the React tree, so refresh matches.
    void router.invalidate();
  }

  return <SharedLanguageSelect locale={locale} onSelect={change} />;
}
