import { defaultTheme, ThemeHead, ThemeProvider } from "@kipivo/ui/components/theme-provider";
import { TooltipProvider } from "@kipivo/ui/components/tooltip";
import {
  createRootRouteWithContext,
  HeadContent,
  Scripts,
  useMatches,
  useRouter,
} from "@tanstack/react-router";
import { getLocale, type Locale } from "@kipivo/i18n/runtime";
import { useLayoutEffect, type ReactNode } from "react";
import type { PolicyUrls } from "@/env.server";
import { AccountProvider } from "@/features/account/session";
import { NotFound } from "@/features/errors/not-found";
import { LocaleProvider, useLocale } from "@/features/i18n/locale";
import { SidebarHead } from "@/layout/sidebar-head";
import "@/styles/globals.css";

export const Route = createRootRouteWithContext<{ policyLinks: PolicyUrls }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
    ],
    // Dependencies can load schemas while the client entry is still evaluating.
    scripts: [{ children: "(globalThis.__zod_globalConfig ??= {}).jitless = true;" }],
  }),
  shellComponent: Document,
  notFoundComponent: NotFound,
});

function useLang(locale: Locale) {
  const lang = useMatches({
    select: (matches) =>
      matches.reduce<Locale | undefined>((lang, match) => match.staticData.lang ?? lang, undefined),
  });
  return lang ?? locale;
}

/** Content language can differ from the saved preference on English-only routes. */
function LangSync() {
  const lang = useLang(useLocale());
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return null;
}

function Document({ children }: { children: ReactNode }) {
  const locale = getLocale();
  const lang = useLang(locale);
  const nonce = useRouter().options.ssr?.nonce;
  const inWorkspace = useMatches({
    select: (matches) => matches.some((m) => m.routeId === "/(app)"),
  });
  return (
    <html
      lang={lang}
      className={`${defaultTheme} bg-background font-sans text-foreground has-data-[public-frame]:scrollbar-gutter-stable`}
      suppressHydrationWarning
    >
      <head>
        <HeadContent />
        <ThemeHead nonce={nonce} />
        {inWorkspace && <SidebarHead nonce={nonce} />}
      </head>
      <body className="min-h-svh">
        <ThemeProvider>
          <TooltipProvider>
            <LocaleProvider initialLocale={locale}>
              <LangSync />
              <AccountProvider>{children}</AccountProvider>
            </LocaleProvider>
          </TooltipProvider>
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}
