import { ThemeHead, ThemeProvider } from "@kipivo/ui/components/theme-provider";
import { TooltipProvider } from "@kipivo/ui/components/tooltip";
import { ClientOnly, createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { LocaleProvider } from "../features/preferences/locale";
import { WindowPreferences } from "../features/preferences/window";
import styles from "../styles.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Kipivo" },
    ],
    links: [{ rel: "stylesheet", href: styles }],
  }),
  shellComponent: Document,
});

function Document({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <ThemeHead defaultPreference="system" />
      </head>
      <body>
        {/* The packaged HTML contains only the shell until the client resolves its route. */}
        <ClientOnly>
          <ThemeProvider defaultPreference="system" animateChanges={false}>
            <TooltipProvider>
              <LocaleProvider>
                <WindowPreferences />
                {children}
              </LocaleProvider>
            </TooltipProvider>
          </ThemeProvider>
        </ClientOnly>
        <Scripts />
      </body>
    </html>
  );
}
