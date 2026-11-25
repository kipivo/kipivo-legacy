import { m } from "@kipivo/i18n/messages";
import { cn } from "@kipivo/ui/lib/utils";
import type { ReactNode } from "react";
import { HeaderActions } from "@/components/header-actions";
import { HomeLink } from "@/components/home-link";
import { SkipLink } from "@/components/skip-link";

export function PublicFrame({
  children,
  menu,
  navigation,
  actions,
}: {
  children: ReactNode;
  menu?: ReactNode;
  navigation?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      data-public-frame=""
      className="flex min-h-svh flex-col [--page-max-width:84rem] max-sm:[--page-gutter:clamp(1rem,5vw,1.5rem)]"
    >
      <SkipLink target="main-content" label={m.skipToContent()} />
      <header
        id="top"
        tabIndex={-1}
        className="sticky top-0 z-10 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/75"
      >
        <div className="page-gutter">
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 sm:py-4",
              !menu && "@container/public-header",
              navigation && "xl:grid xl:grid-cols-[1fr_auto_1fr] xl:gap-x-6",
            )}
          >
            <div
              className="flex min-w-0 items-center gap-2
                @max-[18.5rem]/public-header:**:data-[slot=wordmark-name]:sr-only
                pointer-coarse:@max-[20.75rem]/public-header:**:data-[slot=wordmark-name]:sr-only"
            >
              {menu}
              <HomeLink />
            </div>
            {navigation}
            {actions ?? <HeaderActions />}
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
