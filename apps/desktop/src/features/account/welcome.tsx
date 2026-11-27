import logo from "@assets/logo.svg?no-inline";
import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Wordmark } from "@kipivo/ui";
import { Button } from "@kipivo/ui/components/button";
import { LanguageSelect } from "@kipivo/ui/components/language-select";
import { ThemeSwitch } from "@kipivo/ui/components/theme-provider";
import { cn } from "@kipivo/ui/lib/utils";
import { isMacDesktop } from "../preferences/window";
import type { DesktopAuthActivity, DesktopSession } from "./use-session";

const signInSteps = [
  { phase: "opening", label: m.desktopWelcomeStepBrowser, status: m.desktopAuthOpening },
  { phase: "waiting", label: m.desktopWelcomeStepApprove, status: m.desktopAuthWaiting },
  { phase: "finishing", label: m.desktopWelcomeStepReturn, status: m.desktopAuthFinishing },
] as const;

export function WelcomeScreen({
  locale,
  onSelectLocale,
  session,
  activity,
  errorMessage,
  onSignIn,
  onCancel,
  onRetry,
}: {
  locale: Locale;
  onSelectLocale: (locale: Locale) => void;
  session: DesktopSession;
  activity: DesktopAuthActivity;
  errorMessage: string | null;
  onSignIn: () => Promise<void>;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const options = { locale };
  const checking = session.status === "checking";
  const activeStep = signInSteps.findIndex(({ phase }) => phase === activity);
  const progress = signInSteps[activeStep]?.status({}, options);

  return (
    <main className="grid min-h-dvh grid-rows-[1fr_auto_1fr] bg-background">
      <header
        data-tauri-drag-region="deep"
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 self-start select-none",
          isMacDesktop()
            ? "min-h-11 py-0.5 pr-3 pl-[calc(var(--desktop-titlebar-inset,76px)+0.75rem)]"
            : "px-6 pt-5 md:px-10 md:pt-6",
        )}
      >
        <Wordmark logo={logo} name="Kipivo" variant="framed" />
        <div className="theme-switch-icons flex items-center gap-2">
          <LanguageSelect locale={locale} onSelect={onSelectLocale} />
          <ThemeSwitch locale={locale} />
        </div>
      </header>

      <div className="flex justify-center px-4 py-5">
        {checking ? (
          <div role="status" className="flex items-center gap-2.5 text-sm text-muted-foreground">
            <span
              aria-hidden="true"
              className="size-2 rounded-full bg-primary motion-safe:animate-pulse"
            />
            {m.desktopAuthChecking({}, options)}
          </div>
        ) : (
          <section
            aria-labelledby="desktop-sign-in-heading"
            className="grid w-full max-w-md grid-rows-[1fr_auto_1fr] gap-5 rounded-2xl border bg-card p-6 sm:p-8"
          >
            <div className="self-end text-center">
              <h1
                id="desktop-sign-in-heading"
                className="font-heading text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-[1.75rem]"
              >
                {m.desktopWelcomeHeading({}, options)}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-pretty text-muted-foreground">
                {m.desktopWelcomeIntro({}, options)}
              </p>
              {errorMessage && (
                <p role="alert" className="mt-3 text-sm leading-relaxed text-destructive">
                  {errorMessage}
                </p>
              )}
            </div>

            <div className="relative grid gap-2.5">
              <div
                role="status"
                aria-atomic="true"
                className={
                  progress
                    ? "flex min-h-11 items-center justify-center gap-2.5 rounded-lg bg-muted px-3 py-2 text-center text-sm font-medium"
                    : "sr-only"
                }
              >
                {progress && (
                  <>
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse"
                    />
                    {progress}
                  </>
                )}
              </div>
              {session.status === "unavailable" ? (
                <Button size="lg" className="h-11 w-full" onClick={onRetry}>
                  {m.desktopAuthRetry({}, options)}
                </Button>
              ) : activity === "waiting" ? (
                <Button variant="outline" size="lg" className="h-11 w-full" onClick={onCancel}>
                  {m.actionCancel({}, options)}
                </Button>
              ) : !progress ? (
                <Button size="lg" className="h-11 w-full" onClick={() => void onSignIn()}>
                  {m.desktopAuthSignIn({}, options)}
                </Button>
              ) : null}
            </div>

            <ol className="grid content-start gap-2 border-t pt-4 text-sm">
              {signInSteps.map(({ phase, label }, index) => {
                const isCurrent = index === activeStep;
                return (
                  <li
                    key={phase}
                    aria-current={isCurrent ? "step" : undefined}
                    className={cn(
                      "flex items-center gap-2.5 text-muted-foreground",
                      isCurrent && "font-medium text-foreground",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs tabular-nums",
                        isCurrent && "bg-primary text-primary-foreground",
                        index < activeStep && "bg-primary/10 text-foreground",
                      )}
                    >
                      {index + 1}
                    </span>
                    {label({}, options)}
                  </li>
                );
              })}
            </ol>
          </section>
        )}
      </div>
    </main>
  );
}
