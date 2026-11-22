import { defaultTheme, ThemeHead, ThemeProvider } from "@kipivo/ui/components/theme-provider";
import { TooltipProvider } from "@kipivo/ui/components/tooltip";
import { createRootRoute, HeadContent, Scripts, useMatches } from "@tanstack/react-router";
import type { Locale } from "@kipivo/i18n/runtime";
import { useLayoutEffect, type ReactNode } from "react";
import { CloudflareAnalytics } from "@/cloudflare-analytics";
import { AccountProvider } from "@/features/account/session";
import { NotFound } from "@/features/errors/not-found";
import { getLocale, LocaleProvider, useLocale } from "@/features/i18n/locale";
import "@/styles/globals.css";

export const Route = createRootRoute({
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
  }),
  shellComponent: RootDocument,
  notFoundComponent: NotFound,
});

function useDocumentLanguage(locale: Locale) {
  const language = useMatches({
    select: (matches) =>
      matches.reduce<Locale | undefined>(
        (language, match) => match.staticData.contentLanguage ?? language,
        undefined,
      ),
  });
  return language ?? locale;
}

/** Content language can differ from the saved preference on English-only routes. */
function DocumentLanguage() {
  const language = useDocumentLanguage(useLocale());
  useLayoutEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return null;
}

function RootDocument({ children }: { children: ReactNode }) {
  const locale = getLocale();
  const language = useDocumentLanguage(locale);
  return (
    <html
      lang={language}
      className={`${defaultTheme} bg-background font-sans text-foreground has-data-[public-frame]:scrollbar-gutter-stable`}
      suppressHydrationWarning
    >
      <head>
        <HeadContent />
        <ThemeHead />
      </head>
      <body className="min-h-svh">
        <ThemeProvider>
          <TooltipProvider>
            <LocaleProvider initialLocale={locale}>
              <DocumentLanguage />
              <AccountProvider>{children}</AccountProvider>
            </LocaleProvider>
          </TooltipProvider>
        </ThemeProvider>
        <CloudflareAnalytics />
        <Scripts />
      </body>
    </html>
  );
}
