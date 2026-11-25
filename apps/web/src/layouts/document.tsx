import { defaultTheme, ThemeHead, ThemeProvider } from "@kipivo/ui/components/theme-provider";
import { TooltipProvider } from "@kipivo/ui/components/tooltip";
import { HeadContent, Scripts, useMatches, useRouter } from "@tanstack/react-router";
import { getLocale, type Locale } from "@kipivo/i18n/runtime";
import { useLayoutEffect, type ReactNode } from "react";
import { AccountProvider } from "@/features/account/session";
import { LocaleProvider, useLocale } from "@/store/locale";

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

export function RootDocument({ children }: { children: ReactNode }) {
  const locale = getLocale();
  const lang = useLang(locale);
  const nonce = useRouter().options.ssr?.nonce;
  return (
    <html
      lang={lang}
      className={`${defaultTheme} bg-background font-sans text-foreground`}
      suppressHydrationWarning
    >
      <head>
        <HeadContent />
        <ThemeHead nonce={nonce} />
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
