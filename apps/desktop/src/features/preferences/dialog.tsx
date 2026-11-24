import { SettingsIcon } from "@kipivo/ui/icons";
import { languageNames } from "@kipivo/i18n/languages";
import { m } from "@kipivo/i18n/messages";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@kipivo/ui/components/dialog";
import { LanguageSelect } from "@kipivo/ui/components/language-select";
import { Separator } from "@kipivo/ui/components/separator";
import { SidebarMenuButton } from "@kipivo/ui/components/sidebar";
import { ThemeSwitch } from "@kipivo/ui/components/theme-provider";
import { useLocale, useSetLocale } from "./locale";

export function AppearanceDialog() {
  const locale = useLocale();
  const setLocale = useSetLocale();
  const options = { locale };
  const title = m.homeAppearance({}, options);

  return (
    <Dialog>
      <DialogTrigger aria-label={title} title={title} render={<SidebarMenuButton />}>
        <SettingsIcon aria-hidden="true" />
        <span className="group-data-[compact=true]/sidebar:sr-only">{title}</span>
      </DialogTrigger>
      <DialogContent closeLabel={m.actionClose({}, options)} className="p-5">
        <DialogTitle>{title}</DialogTitle>
        <div className="flex items-center justify-between gap-3 pt-2">
          <p className="font-medium">{m.themeLabel({}, options)}</p>
          <ThemeSwitch locale={locale} />
        </div>
        <Separator />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium">{m.languageLabel({}, options)}</p>
            <p className="truncate text-xs text-muted-foreground" lang={locale}>
              {languageNames[locale]}
            </p>
          </div>
          <LanguageSelect locale={locale} onSelect={setLocale} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
