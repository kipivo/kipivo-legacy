import { m } from "@kipivo/i18n/messages";
import { readStatusPageUrl } from "@kipivo/shared/site";
import { Wordmark } from "@kipivo/ui";
import { buttonVariants } from "@kipivo/ui/components/button";
import { cn } from "@kipivo/ui/lib/utils";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { LinkItem } from "fumadocs-ui/layouts/shared";
import { DocsLayout, useSpaciousLayout } from "fumadocs-ui/layouts/spacious";
import type { ComponentProps } from "react";
import logo from "@assets/logo.svg?no-inline";
import { source } from "../../content";
import { useGuideLocation } from "../../link";
import { GuidePreferences } from "../../preferences";

export const Route = createFileRoute("/(docs)")({ component: GuidesLayout });

const statusPageUrl = readStatusPageUrl(import.meta.env.VITE_STATUS_URL);

function DocsActions({ className, ...props }: ComponentProps<"div">) {
  const { menuItems } = useSpaciousLayout();
  return (
    <div {...props} className={cn("flex items-center gap-2", className)}>
      <GuidePreferences />
      {menuItems.map(
        (item) =>
          item.type === "icon" && (
            <LinkItem
              key={item.url}
              item={item}
              aria-label={item.label}
              className={buttonVariants({ variant: "ghost", size: "icon" })}
            >
              {item.icon}
            </LinkItem>
          ),
      )}
    </div>
  );
}

function GuidesLayout() {
  const { language } = useGuideLocation();
  return (
    <DocsLayout
      tree={source.getPageTree(language)}
      nav={{
        url: "/",
        title: <Wordmark logo={logo} name="Kipivo" variant="framed" />,
      }}
      githubUrl="https://github.com/kipivo/kipivo"
      links={
        statusPageUrl
          ? [
              {
                text: m.systemStatus({}, { locale: language }),
                url: statusPageUrl,
                on: "menu",
                external: true,
              },
            ]
          : undefined
      }
      slots={{ actions: DocsActions, themeSwitch: GuidePreferences }}
    >
      <Outlet />
    </DocsLayout>
  );
}
