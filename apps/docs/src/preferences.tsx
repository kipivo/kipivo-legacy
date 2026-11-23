import { setLocalePreference } from "@kipivo/i18n/preference";
import { LanguageSelect } from "@kipivo/ui/components/language-select";
import { ThemeSwitch } from "@kipivo/ui/components/theme-provider";
import { guideUrl } from "./language";
import { useGuideLocation } from "./link";

export function GuidePreferences() {
  const { language, slugs } = useGuideLocation();
  return (
    <div className="flex items-center gap-2">
      <LanguageSelect
        locale={language}
        onSelect={(next) => {
          setLocalePreference(next);
          window.location.assign(guideUrl(slugs, next) + window.location.search);
        }}
      />
      <ThemeSwitch locale={language} />
    </div>
  );
}
