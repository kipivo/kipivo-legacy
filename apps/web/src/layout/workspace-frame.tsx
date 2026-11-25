import { Wordmark } from "@kipivo/ui";
import { ThemeToggle } from "@kipivo/ui/components/theme-toggle";
import { Link } from "@tanstack/react-router";
import { useLayoutEffect, type ReactNode } from "react";
import logo from "@assets/logo.svg?no-inline";
import { UserButton } from "@/features/account/user-button";
import { SidebarToggle } from "./sidebar";
import { sidebarCollapsedAttribute } from "./sidebar-head";
import { useSidebarStore } from "./sidebar-store";
import { SkipLink } from "./skip-link";
import { WorkspaceBreadcrumb } from "./workspace-breadcrumb";
import { WorkspaceNav } from "./workspace-nav";

export function WorkspaceFrame({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    const sync = ({ collapsed }: ReturnType<typeof useSidebarStore.getState>) =>
      document.documentElement.toggleAttribute(sidebarCollapsedAttribute, collapsed);
    // The persisted client snapshot is available even during the hydration render.
    sync(useSidebarStore.getState());
    return useSidebarStore.subscribe(sync);
  }, []);

  return (
    <div
      className="workspace-shell min-h-svh bg-background text-foreground
        [--page-max-width:var(--container-workspace)] [--page-gutter:clamp(1rem,4vw,1.5rem)]
        max-md:pb-(--workspace-nav-clearance) md:grid
        md:grid-cols-[12rem_minmax(0,1fr)] md:[--page-gutter:clamp(1.125rem,2.5vw,2.5rem)]
        [--workspace-rail-width:3.5rem] pointer-coarse:[--workspace-rail-width:4rem]
        sidebar-collapsed:grid-cols-[var(--workspace-rail-width)_minmax(0,1fr)]
        md:motion-safe:has-[[data-motion-ready]]:[--sidebar-slide:200ms_cubic-bezier(0.25,0.8,0.25,1)]
        md:motion-safe:has-[[data-motion-ready]]:[--sidebar-fade:120ms_ease-out]
        md:motion-safe:[transition:grid-template-columns_var(--sidebar-slide,0s)]"
    >
      <SkipLink target="workspace-content" label="Skip to content" />
      <aside
        id="workspace-sidebar"
        className="bg-card md:sticky md:top-0 md:flex md:h-dvh md:min-w-0 md:flex-col md:gap-3 md:overflow-hidden
          md:border-r md:pt-4 md:pb-3"
      >
        <div className="hidden shrink-0 px-2.5 md:flex sidebar-collapsed:justify-center sidebar-collapsed:px-1">
          <Link
            to="/workbench"
            className="control-focus inline-flex min-h-9 max-w-full items-center rounded-sm px-1.5
              pointer-coarse:min-h-11 [&>div]:gap-1.5 [&>div]:text-[1.375rem]/[normal] [&>div]:tracking-[-0.04em]
              [&_img]:size-8 [&_img]:shrink-0 [&_[data-slot=wordmark-name]]:sidebar-label
              sidebar-collapsed:[&_[data-slot=wordmark-name]]:absolute"
            aria-label="Kipivo workbench"
          >
            <Wordmark logo={logo} name="Kipivo" />
          </Link>
        </div>
        <WorkspaceNav />
        <div className="mx-2.5 hidden shrink-0 border-t pt-2 md:grid sidebar-collapsed:mx-1">
          <UserButton variant="sidebar" />
        </div>
      </aside>
      <div className="min-w-0">
        <header className="border-b bg-card md:bg-transparent">
          <div className="page-gutter flex min-h-13 items-center justify-between gap-2 md:min-h-10 md:justify-start">
            <div className="hidden shrink-0 items-center gap-1 md:flex">
              <SidebarToggle />
              <ThemeToggle />
            </div>
            <WorkspaceBreadcrumb />
            <div className="flex shrink-0 items-center gap-1 md:hidden">
              <ThemeToggle />
              <UserButton variant="avatar" />
            </div>
          </div>
        </header>
        <main
          id="workspace-content"
          tabIndex={-1}
          className="page-gutter @container/workspace pt-5 pb-6 outline-none md:pt-6"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
