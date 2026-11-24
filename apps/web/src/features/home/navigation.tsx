import { baseLocale } from "@kipivo/i18n/runtime";
import { m } from "@kipivo/i18n/messages";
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
import { ThemeSwitch } from "@/features/i18n/theme-switch";
import { Link, useHydrated, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useLocale } from "@/features/i18n/locale";
import { LanguageSelect } from "@/features/i18n/language-select";
import { PolicyLinks } from "@/features/legal/links";
import { HeaderActions } from "@/layout/header-actions";
import { HomeLink } from "@/layout/home-link";
import { homeScrollBehavior } from "./scroll";

function useHomeLinks() {
  const locale = useLocale();
  return [
    { href: "#example", label: m.homeExampleRun },
    { href: "#quickstart", label: m.homeQuickstart },
    { href: "#workspace-guide", label: m.homeGuide },
    { href: locale === baseLocale ? "/docs" : `/docs/${locale}`, label: m.homeDocs },
  ];
}

const repositoryUrl = "https://github.com/kipivo/kipivo";

const footerLink =
  "control-focus inline-flex min-h-8 items-center rounded-sm underline-offset-4 transition-colors hover:text-foreground hover:underline pointer-coarse:min-h-11";

const sectionIds = ["example", "quickstart", "workspace-guide"] as const;

function useActiveSection() {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => element !== null);
    if (elements.length === 0) return;

    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        const current = sectionIds.find((id) => visible.has(id)) ?? null;
        setActive(current);
      },
      { rootMargin: "-20% 0px -55% 0px" },
    );

    for (const element of elements) observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return active;
}

export function HomeNavigation() {
  const homeLinks = useHomeLinks();
  const active = useActiveSection();
  return (
    <nav aria-label={m.homeNavigation()} className="hidden lg:block">
      <ul className="flex items-center justify-center gap-1 text-sm font-medium text-muted-foreground">
        {homeLinks.map(({ href, label }) => {
          const isCurrent = href.startsWith("#") && active === href.slice(1);
          return (
            <li key={href}>
              <a
                href={href}
                aria-current={isCurrent ? "location" : undefined}
                className={cn(
                  "control-focus inline-flex min-h-8 items-center rounded-lg px-2 whitespace-nowrap transition-colors hover:bg-muted hover:text-foreground xl:px-3 pointer-coarse:min-h-11",
                  isCurrent && "bg-muted text-foreground",
                )}
              >
                {label()}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function HomeHeaderActions() {
  return (
    <HeaderActions>
      <div className="theme-switch-icons hidden items-center gap-2 lg:flex xl:gap-3">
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

export function HomeMenu() {
  const homeLinks = useHomeLinks();
  const hydrated = useHydrated();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const destination = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 64rem)");
    function closeOnDesktop(event: MediaQueryListEvent) {
      if (event.matches) setOpen(false);
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [open]);

  function selectSection(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    destination.current = event.currentTarget.hash;
    setOpen(false);
  }

  function followSection(visible: boolean) {
    if (visible || !destination.current) return;
    const hash = destination.current;
    // Wait for the dialog to release its focus trap and scroll lock.
    requestAnimationFrame(() => {
      destination.current = null;
      const sectionId = hash.slice(1);
      const section = document.getElementById(sectionId);
      if (!section) return;

      const behavior = homeScrollBehavior();
      section.focus({ preventScroll: true });
      if (window.location.hash === hash) {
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
            className="rounded-full lg:hidden"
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
            {homeLinks.map(({ href, label }) => (
              <li key={href}>
                <a
                  href={href}
                  onClick={href.startsWith("#") ? selectSection : undefined}
                  className="control-focus flex min-h-11 items-center rounded-lg px-3 font-medium transition-colors hover:bg-muted"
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
              {homeLinks.map(({ href, label }) => (
                <li key={href}>
                  <a href={href} className={footerLink}>
                    {label()}
                  </a>
                </li>
              ))}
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
