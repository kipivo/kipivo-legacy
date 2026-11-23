import logo from "@assets/logo.svg?no-inline";
import { m } from "@kipivo/i18n/messages";
import { Wordmark } from "@kipivo/ui";
import { LanguageSelect } from "@kipivo/ui/components/language-select";
import { ThemeSwitch } from "@kipivo/ui/components/theme-provider";
import { Board } from "@kipivo/workbench";
import { createFileRoute } from "@tanstack/react-router";
import { AccountControls } from "../features/account/controls";
import { useDesktopSession } from "../features/account/use-session";
import { WelcomeScreen } from "../features/account/welcome";
import { useLocale, useSetLocale } from "../features/preferences/locale";

export const Route = createFileRoute("/")({ component: Workbench });

function Workbench() {
  const locale = useLocale();
  const setLocale = useSetLocale();
  const { session, activity, errorMessage, signIn, signOut, cancelSignIn, retry } =
    useDesktopSession(locale);

  if (session.status !== "ready" || !session.account) {
    return (
      <WelcomeScreen
        locale={locale}
        onSelectLocale={setLocale}
        session={session}
        activity={activity}
        errorMessage={errorMessage}
        onSignIn={signIn}
        onCancel={cancelSignIn}
        onRetry={retry}
      />
    );
  }

  return (
    <div className="workspace-shell flex min-h-svh flex-col">
      <header className="sticky top-0 z-10 border-b border-border bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
        <div className="mx-auto flex w-full max-w-workspace flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 py-2.5 md:px-10">
          <Wordmark logo={logo} name="Kipivo" variant="framed" />
          <div className="theme-switch-icons flex flex-wrap items-center justify-end gap-2">
            <LanguageSelect locale={locale} onSelect={setLocale} />
            <ThemeSwitch locale={locale} />
            <AccountControls
              locale={locale}
              account={session.account}
              activity={activity}
              onSignOut={signOut}
            />
          </div>
        </div>
        {errorMessage && (
          <div className="border-t border-destructive/20 bg-destructive/10">
            <p
              role="alert"
              className="mx-auto w-full max-w-workspace px-6 py-2 text-xs font-medium text-destructive md:px-10"
            >
              {errorMessage}
            </p>
          </div>
        )}
      </header>
      <main className="@container/workspace mx-auto w-full max-w-workspace flex-1 px-6 py-6 md:px-10 md:py-8">
        <Board
          scope="desktop"
          locale={locale}
          description={m.desktopBoardDescription({}, { locale })}
        />
      </main>
    </div>
  );
}
