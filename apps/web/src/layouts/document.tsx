import { defaultTheme, ThemeHead, ThemeProvider } from "@kipivo/ui/components/theme-provider";
import { TooltipProvider } from "@kipivo/ui/components/tooltip";
import { HeadContent, Scripts, useMatches, useRouter } from "@tanstack/react-router";
import type { Locale } from "@kipivo/i18n/runtime";
import type { ReactNode } from "react";
import { AccountProvider } from "@/features/account/session";
import { useLocale } from "@/store/locale";

/** English-only routes can override the preferred language for the document. */
function useLang() {
  const { locale } = useLocale();
  const lang = useMatches({
    select: (matches) =>
      matches.reduce<Locale | undefined>((lang, match) => match.staticData.lang ?? lang, undefined),
  });
  return lang ?? locale;
}

export function RootDocument({ children }: { children: ReactNode }) {
  const lang = useLang();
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
            <AccountProvider>{children}</AccountProvider>
          </TooltipProvider>
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}
