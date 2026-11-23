import { m } from "@kipivo/i18n/messages";
import { LanguageSelect } from "@kipivo/ui/components/language-select";
import { ThemeSwitch } from "@kipivo/ui/components/theme-provider";
import { Board } from "@kipivo/workbench";
import { createFileRoute } from "@tanstack/react-router";
import { AccountControls } from "../features/account/controls";
import { useLocale, useSetLocale } from "../features/preferences/locale";

export const Route = createFileRoute("/")({ component: Workbench });

function Workbench() {
  const locale = useLocale();
  const setLocale = useSetLocale();
  return (
    <main className="workspace-shell @container/workspace mx-auto min-h-svh max-w-workspace px-6 py-6 md:px-10 md:py-8">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="theme-switch-icons flex items-center gap-2">
          <LanguageSelect locale={locale} onSelect={setLocale} />
          <ThemeSwitch locale={locale} />
        </div>
        <AccountControls locale={locale} />
      </header>
      <Board
        scope="desktop"
        locale={locale}
        description={m.desktopBoardDescription({}, { locale })}
      />
    </main>
  );
}
