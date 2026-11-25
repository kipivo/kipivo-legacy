import { guideUrl } from "docs/language";
import { m } from "@kipivo/i18n/messages";
import { resolveStatusPageUrl } from "@kipivo/shared/site";
import { ArrowUpRightIcon, CloseIcon, GitHubIcon, MenuIcon } from "@kipivo/ui/icons";
import { Button, buttonVariants } from "@kipivo/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@kipivo/ui/components/dialog";
import { cn } from "@kipivo/ui/lib/utils";
import { env } from "@/env";
import { ThemeSwitch } from "@/features/i18n/theme-switch";
import { Link, useHydrated, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useLocale } from "@/features/i18n/locale";
import { LanguageSelect } from "@/features/i18n/language-select";
import { PolicyLinks } from "@/features/legal/links";
import { HeaderActions } from "@/layout/header-actions";
import { HomeLink } from "@/layout/home-link";
import { homeScrollBehavior } from "./scroll";
import { homeSections, type HomeSectionId } from "./sections";

const sectionLinks = homeSections.map(({ id, label }) => ({ href: `#${id}`, section: id, label }));

function useHomeLinks() {
  const locale = useLocale();
  return [...sectionLinks, { href: guideUrl([], locale), section: null, label: m.homeDocs }];
}

const repositoryUrl = "https://github.com/kipivo/kipivo";

const footerLink =
  "control-focus inline-flex min-h-8 items-center rounded-sm underline-offset-4 transition-colors hover:text-foreground hover:underline pointer-coarse:min-h-11";

const currentLink =
  "aria-[current=location]:bg-muted aria-[current=location]:text-foreground forced-colors:aria-[current=location]:underline";

export function HomeNavigation({ activeSection }: { activeSection: HomeSectionId | null }) {
  const homeLinks = useHomeLinks();
  return (
    <nav aria-label={m.homeNavigation()} className="hidden xl:block">
      <ul className="flex items-center justify-center gap-1 text-sm font-medium text-muted-foreground">
        {homeLinks.map(({ href, section, label }) => (
          <li key={href}>
            <a
              href={href}
              aria-current={section && section === activeSection ? "location" : undefined}
              className={cn(
                "control-focus inline-flex min-h-8 items-center rounded-lg px-2 whitespace-nowrap transition-colors hover:bg-muted hover:text-foreground xl:px-3 pointer-coarse:min-h-11",
                currentLink,
              )}
            >
              {label()}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function HomeHeaderActions() {
  return (
    <HeaderActions>
      <div className="theme-switch-icons hidden items-center gap-3 xl:flex">
        <a
          href={repositoryUrl}
          aria-label="GitHub"
          title="GitHub"
          className={cn(
            buttonVariants({ variant: "outline", size: "icon" }),
            "h-auto w-[calc(2.25rem+2px)] self-stretch rounded-full text-muted-foreground pointer-coarse:w-[calc(3rem+2px)]",
          )}
        >
          <GitHubIcon strokeWidth={1.8} aria-hidden="true" />
        </a>
        <LanguageSelect />
        <ThemeSwitch />
      </div>
    </HeaderActions>
  );
}

export function HomeMenu({ activeSection }: { activeSection: HomeSectionId | null }) {
  const homeLinks = useHomeLinks();
  const hydrated = useHydrated();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const destination = useRef<HomeSectionId | null>(null);

  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 80rem)");
    function closeOnDesktop(event: MediaQueryListEvent) {
      if (event.matches) setOpen(false);
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [open]);

  function selectSection(event: MouseEvent<HTMLAnchorElement>, section: HomeSectionId) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    destination.current = section;
    setOpen(false);
  }

  function followSection(visible: boolean) {
    if (visible || !destination.current) return;
    const sectionId = destination.current;
    // Wait for the dialog to release its focus trap and scroll lock.
    requestAnimationFrame(() => {
      destination.current = null;
      const section = document.getElementById(sectionId);
      if (!section) return;

      const behavior = homeScrollBehavior();
      section.focus({ preventScroll: true });
      if (window.location.hash === `#${sectionId}`) {
        section.scrollIntoView({ behavior });
      } else {
        void navigate({
          to: "/",
          search: true,
          hash: sectionId,
          hashScrollIntoView: { behavior },
        });
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen} onOpenChangeComplete={followSection}>
      <DialogTrigger
        aria-label={m.homeOpenNavigation()}
        render={
          <Button
            variant="outline"
            size="icon-lg"
            className="rounded-full xl:hidden"
            disabled={!hydrated}
          />
        }
      >
        <MenuIcon strokeWidth={2} aria-hidden="true" />
      </DialogTrigger>
      <DialogContent
        presentation="drawer"
        showCloseButton={false}
        finalFocus={() => (destination.current ? false : true)}
        className="gap-5 p-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
          <DialogTitle>{m.homeNavigation()}</DialogTitle>
          <DialogClose
            aria-label={m.homeCloseNavigation()}
            render={<Button variant="ghost" size="icon" className="rounded-full" />}
          >
            <CloseIcon strokeWidth={2} aria-hidden="true" />
          </DialogClose>
        </div>
        <nav aria-label={m.homeNavigation()}>
          <ul className="grid gap-1">
            {homeLinks.map(({ href, section, label }) => (
              <li key={href}>
                <a
                  href={href}
                  aria-current={section && section === activeSection ? "location" : undefined}
                  onClick={section ? (event) => selectSection(event, section) : undefined}
                  className={cn(
                    "control-focus flex min-h-11 items-center rounded-lg px-3 font-medium transition-colors hover:bg-muted",
                    currentLink,
                  )}
                >
                  {label()}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-4">
          <span className="text-sm font-medium text-muted-foreground">{m.languageLabel()}</span>
          <LanguageSelect />
        </div>
        <div className="theme-switch-icons flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm font-medium text-muted-foreground">{m.homeAppearance()}</span>
          <ThemeSwitch />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function HomeFooter() {
  const homeLinks = useHomeLinks();
  const workspaceGuide = guideUrl(["workspace-guide"], useLocale());
  const { origin } = useRouter();
  const statusPageUrl = resolveStatusPageUrl(env.VITE_STATUS_URL, new URL(origin).hostname);

  useEffect(() => {
    // Fragments never reach the server. Forward bookmarks for the former homepage guide.
    const forwardGuide = () => {
      if (window.location.hash === "#workspace-guide") {
        window.location.replace(workspaceGuide + window.location.search);
      }
    };
    forwardGuide();
    window.addEventListener("hashchange", forwardGuide);
    return () => window.removeEventListener("hashchange", forwardGuide);
  }, [workspaceGuide]);
  return (
    <footer className="border-t border-border bg-muted/30">
      <div className="page-gutter pt-10 pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:pt-12 lg:pt-14 lg:pb-12">
        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between lg:gap-12">
          <div className="space-y-2.5">
            <HomeLink />
            <p className="text-sm leading-relaxed text-muted-foreground">{m.brandTagline()}</p>
          </div>
          <nav aria-label={m.homeFooter()} className="lg:pt-1">
            <ul className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm font-medium text-muted-foreground sm:flex sm:flex-wrap sm:items-center sm:gap-x-7 sm:gap-y-2">
              <li>
                <Link to="/workbench" className={footerLink}>
                  {m.homeWorkbench()}
                </Link>
              </li>
              <li>
                <a id="workspace-guide" href={workspaceGuide} className={footerLink}>
                  {m.homeGuide()}
                </a>
              </li>
              {homeLinks.map(({ href, label }) => (
                <li key={href}>
                  <a href={href} className={footerLink}>
                    {label()}
                  </a>
                </li>
              ))}
              {statusPageUrl && (
                <li>
                  <a href={statusPageUrl} className={footerLink}>
                    {m.systemStatus()}
                  </a>
                </li>
              )}
            </ul>
          </nav>
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-border/60 pt-5 lg:mt-10 lg:pt-6">
          <small className="font-mono text-xs text-muted-foreground">
            © {new Date().getUTCFullYear()} Kipivo
          </small>
          <div className="flex flex-wrap items-center gap-x-4">
            <PolicyLinks />
            <a
              href={repositoryUrl}
              className={cn(footerLink, "gap-1.5 text-xs font-medium text-muted-foreground")}
            >
              <GitHubIcon strokeWidth={1.8} aria-hidden="true" className="size-3.5" />
              GitHub
              <ArrowUpRightIcon strokeWidth={2} aria-hidden="true" className="size-3" />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
