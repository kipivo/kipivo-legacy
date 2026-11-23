import { ClientOnly, createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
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
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {/* The packaged HTML contains only the shell until the client resolves its route. */}
        <ClientOnly>{children}</ClientOnly>
        <Scripts />
      </body>
    </html>
  );
}
