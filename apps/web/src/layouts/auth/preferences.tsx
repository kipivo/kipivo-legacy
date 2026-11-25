import { LanguageSelect } from "@/features/i18n/language-select";
import { ThemeSwitch } from "@/features/i18n/theme-switch";

export function AuthPreferences({ languageSwitch }: { languageSwitch?: boolean }) {
  if (!languageSwitch) return <ThemeSwitch />;
  return (
    <div className="flex items-center gap-2">
      <LanguageSelect />
      <ThemeSwitch />
    </div>
  );
}
