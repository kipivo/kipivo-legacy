import { m } from "@kipivo/i18n/messages";
import { site } from "@kipivo/shared/site";
import { Page, PageTitle } from "@kipivo/ui/blocks/page";
import { buttonVariants } from "@kipivo/ui/components/button";
import { ChevronRightIcon } from "@kipivo/ui/icons";
import { cn } from "@kipivo/ui/lib/utils";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef } from "react";
import { requireInstallation } from "@/features/account/install-status";
import { useAccountSession } from "@/features/account/session";
import { Assembly } from "@/features/brand/assembly";
import { BackToTop } from "@/features/home/back-to-top";
import { CloudflareAnalytics } from "@/features/home/cloudflare-analytics";
import {
  HomeFooter,
  HomeHeaderActions,
  HomeMenu,
  HomeNavigation,
} from "@/features/home/navigation";
import { RunExample } from "@/features/home/run-example";
import { Quickstart } from "@/features/home/quickstart";
import { useHomeScroll } from "@/features/home/scroll";
import { UmamiAnalytics } from "@/features/home/umami-analytics";
import { WorkspaceGuide } from "@/features/home/workspace-guide";
import { useLocale } from "@/features/i18n/locale";
import { AppFrame } from "@/layout/frame";

const canonicalUrl = `${site.origin}/`;
const heroLink =
  "control-focus inline-flex min-h-9 items-center rounded-sm text-sm font-medium underline decoration-muted-foreground/60 underline-offset-4 hover:decoration-current pointer-coarse:min-h-11";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: m.homeDocumentTitle({ tagline: m.brandTagline() }) },
      { name: "description", content: m.homeIntro() },
    ],
    links: [{ rel: "canonical", href: canonicalUrl }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "Kipivo",
          url: canonicalUrl,
        }),
      },
    ],
  }),
  beforeLoad: requireInstallation,
  component: Home,
});

function Home() {
  const { pageRef, activeSection } = useHomeScroll();
  const locale = useLocale();
  const isZh = locale.startsWith("zh");
  const { session } = useAccountSession();
  const member = session.status === "signed-in";
  const signedOut = session.status === "signed-out";
  const hero = useRef<HTMLElement>(null);
  return (
    <AppFrame
      menu={<HomeMenu activeSection={activeSection} />}
      navigation={<HomeNavigation activeSection={activeSection} />}
      actions={<HomeHeaderActions />}
    >
      <Page ref={pageRef} id="main-content" tabIndex={-1} className="py-0 sm:py-0">
        <section
          ref={hero}
          aria-labelledby="home-title"
          className="relative isolate grid items-center gap-7 py-9 sm:gap-9 sm:py-12 md:grid-cols-[1fr_1fr] md:gap-10 lg:gap-16 lg:py-20
            before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:bg-drafting-grid before:bg-size-[20px_20px,100%_100%]
            before:mask-[linear-gradient(105deg,transparent_10%,#0002_32%,black_72%,#0008)]
            max-md:before:mask-[linear-gradient(180deg,transparent_18%,#0002_38%,#000a_80%,#0004)] print:before:hidden forced-colors:before:hidden
            after:pointer-events-none after:absolute after:inset-0 after:-z-1 after:bg-[linear-gradient(to_right,transparent_43%,var(--primary)_64%)]
            after:mask-drafting-traces after:mask-size-[min(91%,68rem)_auto] after:mask-bottom-right after:mask-no-repeat after:opacity-42
            max-md:after:mask-size-[100%_auto] print:after:hidden forced-colors:after:hidden"
        >
          <div>
            <PageTitle
              id="home-title"
              scale="display"
              className={
                isZh
                  ? "max-w-[8em] text-[clamp(2.85rem,5.4vw,5rem)] leading-[1.14] tracking-[-0.02em]"
                  : "max-w-[10ch] text-[clamp(2.875rem,13.5vw,3.8rem)] leading-[0.98] tracking-[-0.04em] md:text-[clamp(3.25rem,7vw,6rem)]"
              }
            >
              {m.brandTagline()}
            </PageTitle>
            <p className="mt-5 max-w-[42ch] text-base leading-relaxed text-muted-foreground lg:text-lg">
              {m.homeIntro()}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-1 sm:mt-7">
              <Link
                to={signedOut ? "/sign-in" : "/workbench"}
                search={signedOut ? { next: "/workbench" } : {}}
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "h-11 bg-foreground px-5 text-background shadow-xs hover:bg-foreground/90",
                )}
              >
                {signedOut ? m.homeSignInToWorkbench() : m.homeOpenWorkbench()}
                <ChevronRightIcon
                  aria-hidden="true"
                  className="size-4 motion-safe:transition-transform motion-safe:group-hover/button:translate-x-0.5"
                />
              </Link>
              <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-5">
                <a href="#example" className={heroLink}>
                  {m.homeExploreRun()}
                </a>
                {!member && (
                  <Link to="/sign-up" className={heroLink}>
                    {m.homeCreateAccount()}
                  </Link>
                )}
              </div>
            </div>
          </div>
          <Assembly
            fetchPriority="high"
            sequence="hero"
            className="shadow-md shadow-black/8 dark:border-white/12 dark:shadow-black/35"
          />
        </section>
        <RunExample />
        <Quickstart />
        <WorkspaceGuide />
      </Page>
      <HomeFooter />
      {session.status === "signed-out" && (
        <>
          <CloudflareAnalytics />
          <UmamiAnalytics />
        </>
      )}
      <BackToTop hero={hero} />
    </AppFrame>
  );
}
