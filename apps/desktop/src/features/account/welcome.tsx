import logo from "@assets/logo.svg?no-inline";
import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Wordmark } from "@kipivo/ui";
import { Button } from "@kipivo/ui/components/button";
import { LanguageSelect } from "@kipivo/ui/components/language-select";
import { ThemeSwitch } from "@kipivo/ui/components/theme-provider";
import { cn } from "@kipivo/ui/lib/utils";
import type { DesktopAuthActivity, DesktopSession } from "./use-session";

function AssemblyArtwork() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 560 360"
      width={560}
      height={360}
      aria-hidden="true"
      className="block h-auto w-full"
    >
      <defs>
        <pattern id="desktop-dots" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" fill="#48443d" />
        </pattern>
        <linearGradient id="desktop-lid" x2="1" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor="#ffac71" />
          <stop offset="1" stopColor="#ff7050" />
        </linearGradient>
        <pattern id="desktop-traces" width="18" height="18" patternUnits="userSpaceOnUse">
          <path d="M0 0H18V18" fill="none" stroke="#784739" strokeWidth="1" />
        </pattern>
        <g id="desktop-base" strokeLinejoin="round">
          <path d="M-94 -94 H94 V94 H-94Z" />
        </g>
        <g id="desktop-register" fill="none" stroke="#aca69a" strokeWidth="1">
          <path d="M-5 0H5 M0 -5V5" />
        </g>
      </defs>
      <rect width="560" height="360" fill="#201f1e" />
      <rect width="560" height="360" fill="url(#desktop-dots)" />
      <g stroke="#615a50" fill="none" strokeDasharray="3 6">
        <path d="M40 156 494 365 M62 359 520 149 M280 24V344" />
      </g>
      <g transform="matrix(1 .46 -1 .46 280 245)">
        <use href="#desktop-base" transform="translate(6 6)" fill="#171717" stroke="#776e61" />
        <use href="#desktop-base" fill="#343330" stroke="#aaa090" />
        <path d="M-83 -83H83V83H-83Z" fill="none" stroke="#787368" />
        <g fill="#b1a58e">
          <circle cx="-75" cy="-75" r="3" />
          <circle cx="75" cy="-75" r="3" />
          <circle cx="75" cy="75" r="3" />
          <circle cx="-75" cy="75" r="3" />
        </g>
      </g>
      <g stroke="#b68b63" strokeDasharray="3 5">
        <path d="M92 151v94 M468 151v94 M280 238v94" />
      </g>
      <g transform="matrix(1 .46 -1 .46 280 195)">
        <use href="#desktop-base" transform="translate(4 4)" fill="#372722" stroke="#935642" />
        <use href="#desktop-base" fill="#66392f" stroke="#ff9d73" />
        <use href="#desktop-base" fill="url(#desktop-traces)" />
        <g fill="none" stroke="#f69a6b" strokeWidth="2">
          <path d="M-70 65V16L-37 -17H25 M-61 72V26L-28 -7H33 M67 58H30L12 40H-6" />
        </g>
      </g>
      <g transform="matrix(1 .46 -1 .46 280 139)">
        <use href="#desktop-base" transform="translate(5 5)" fill="#c96346" stroke="#ff9974" />
        <use href="#desktop-base" fill="url(#desktop-lid)" stroke="#ffbd8f" />
        <path d="M-83 -83H83V83H-83Z" fill="none" stroke="#bb6244" />
        <g fill="#704536">
          <circle cx="-75" cy="-75" r="2.5" />
          <circle cx="75" cy="-75" r="2.5" />
          <circle cx="75" cy="75" r="2.5" />
          <circle cx="-75" cy="75" r="2.5" />
        </g>
        <g
          transform="translate(-67 -68) scale(1.35)"
          stroke="#332a25"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="15"
          fill="none"
        >
          <path d="M24 24V80" />
          <path d="M26 54 52 28" />
          <path d="M32 48 58 80" />
          <circle cx="77" cy="19" r="9" fill="#ffe4a9" stroke="none" />
        </g>
      </g>
      <g fill="none" stroke="#aaa090">
        <path d="M389 99h37l19 -19h49" />
        <circle cx="389" cy="99" r="2.5" fill="#ffb788" />
        <path d="M176 259h-41l-21 21H63" />
      </g>
      <g fontFamily="monospace" fontSize="12" fill="#c7bdaf">
        <text x="460" y="73">
          01/A
        </text>
        <text x="64" y="297">
          03/C
        </text>
      </g>
      <use href="#desktop-register" x="25" y="24" />
      <use href="#desktop-register" x="535" y="24" />
      <use href="#desktop-register" x="25" y="336" />
      <use href="#desktop-register" x="535" y="336" />
    </svg>
  );
}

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
  const isZh = locale.startsWith("zh");
  const checking = session.status === "checking";
  const activeStep =
    activity === "finishing" ? 2 : activity === "opening" || activity === "waiting" ? 1 : 0;

  const steps = [
    m.desktopWelcomeStepBrowser({}, options),
    m.desktopWelcomeStepApprove({}, options),
    m.desktopWelcomeStepReturn({}, options),
  ];

  return (
    <main className="flex min-h-svh flex-col bg-[radial-gradient(ellipse_at_65%_0%,color-mix(in_oklab,var(--color-brand-coral)_8%,transparent),transparent_60%)]">
      <header
        data-tauri-drag-region
        className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5 select-none md:px-10 md:pt-6 in-data-[desktop-titlebar=overlay]:pt-11 md:in-data-[desktop-titlebar=overlay]:pt-11"
      >
        <Wordmark logo={logo} name="Kipivo" variant="framed" />
        <div className="theme-switch-icons flex items-center gap-2">
          <LanguageSelect locale={locale} onSelect={onSelectLocale} />
          <ThemeSwitch locale={locale} />
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-[66rem] flex-1 items-center px-6 py-8 md:px-10 md:py-12">
        {checking ? (
          <div
            role="status"
            className="mx-auto flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-8 py-7 text-center shadow-sm"
          >
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full bg-primary motion-safe:animate-pulse"
            />
            <p className="text-sm font-medium text-muted-foreground">
              {m.desktopAuthChecking({}, options)}
            </p>
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-[26rem] md:max-w-none md:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] md:rounded-[1.5rem] md:border md:border-border md:bg-card md:p-2.5 md:shadow-xl md:shadow-black/5 dark:md:shadow-black/25">
            <div className="flex items-center justify-center md:px-7 md:py-8 lg:px-10 lg:py-10">
              <div className="w-full max-w-[23rem]">
                <p className="mb-4 flex items-center gap-2.5 font-mono text-xs tracking-wide text-muted-foreground">
                  <span aria-hidden="true" className="h-px w-6 bg-primary" />
                  Kipivo Desktop
                </p>
                <h1
                  className={cn(
                    "font-heading font-bold text-balance text-foreground",
                    isZh
                      ? "text-[clamp(1.75rem,3vw,2.15rem)] leading-[1.2] tracking-[-0.015em]"
                      : "text-[clamp(1.85rem,3.2vw,2.35rem)] leading-[1.08] tracking-[-0.04em]",
                  )}
                >
                  {m.desktopWelcomeHeading({}, options)}
                </h1>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {m.desktopWelcomeIntro({}, options)}
                </p>

                <ol className="mt-6 grid gap-2.5 border-y border-border py-4 text-sm">
                  {steps.map((step, index) => {
                    const isCurrent = activity !== "idle" && index === activeStep;
                    const isCompleted = activity !== "idle" && index < activeStep;
                    return (
                      <li
                        key={step}
                        className={cn(
                          "flex items-center gap-3 transition-colors",
                          isCurrent ? "font-medium text-foreground" : "text-muted-foreground",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "inline-flex size-6 shrink-0 items-center justify-center rounded-md border font-mono text-[11px] font-medium",
                            isCurrent
                              ? "border-primary/40 bg-primary/12 text-primary"
                              : isCompleted
                                ? "border-emerald-600/30 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-300"
                                : "border-border bg-muted/60 text-muted-foreground",
                          )}
                        >
                          0{index + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    );
                  })}
                </ol>

                {errorMessage && (
                  <p
                    role="alert"
                    className="mt-4 rounded-lg border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
                  >
                    {errorMessage}
                  </p>
                )}

                <div className="mt-6 grid gap-2.5">
                  {session.status === "unavailable" ? (
                    <Button size="lg" className="h-11 w-full" onClick={onRetry}>
                      {m.desktopAuthRetry({}, options)}
                    </Button>
                  ) : activity === "waiting" ? (
                    <>
                      <p
                        role="status"
                        className="flex items-center gap-2.5 rounded-lg border border-border bg-muted/60 px-3.5 py-2.5 text-sm text-foreground"
                      >
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse"
                        />
                        <span>{m.desktopAuthWaiting({}, options)}</span>
                      </p>
                      <Button
                        variant="outline"
                        size="lg"
                        className="h-10 w-full"
                        onClick={onCancel}
                      >
                        {m.actionCancel({}, options)}
                      </Button>
                    </>
                  ) : activity === "opening" || activity === "finishing" ? (
                    <Button size="lg" className="h-11 w-full" disabled aria-busy="true">
                      {(activity === "opening" ? m.desktopAuthOpening : m.desktopAuthFinishing)(
                        {},
                        options,
                      )}
                    </Button>
                  ) : (
                    <Button size="lg" className="h-11 w-full" onClick={() => void onSignIn()}>
                      {m.desktopAuthSignIn({}, options)}
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <aside
              aria-label={m.brandAbout({}, options)}
              className="hidden flex-col justify-between overflow-hidden rounded-2xl border border-plate-border bg-[#201f1e] text-on-plate md:flex"
            >
              <AssemblyArtwork />
              <div className="border-t border-white/10 px-6 py-5 lg:px-8 lg:py-6">
                <p className="font-heading text-2xl font-semibold tracking-tight">
                  {m.brandTagline({}, options)}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-on-plate/75">
                  {m.brandDescription({}, options)}
                </p>
              </div>
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
