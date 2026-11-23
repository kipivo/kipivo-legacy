import { Wordmark } from "@kipivo/ui";
import { ThemeToggle } from "@kipivo/ui/components/theme-toggle";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import logo from "@assets/logo.svg?no-inline";
import { UserButton } from "@/features/account/user-button";
import { SidebarToggle } from "./sidebar";
import { useSidebarStore } from "./sidebar-store";
import { SkipLink } from "./skip-link";
import { WorkspaceBreadcrumb } from "./workspace-breadcrumb";
import { WorkspaceNav } from "./workspace-nav";

export function WorkspaceFrame({ children }: { children: ReactNode }) {
  const collapsed = useSidebarStore((state) => state.collapsed);
  return (
    <div
      className="workspace-shell min-h-svh bg-background text-foreground
        [--page-max-width:var(--container-workspace)] [--page-gutter:clamp(1rem,4vw,1.75rem)]
        max-md:pb-(--workspace-nav-clearance) md:grid
        md:grid-cols-[clamp(11.5rem,18.1%,14rem)_minmax(0,1fr)] md:[--page-gutter:clamp(1.5rem,3.4vw,3.5rem)]
        sidebar-collapsed:grid-cols-[4rem_minmax(0,1fr)]
        md:motion-safe:has-[[data-motion-ready]]:[--sidebar-slide:200ms_cubic-bezier(0.25,0.8,0.25,1)]
        md:motion-safe:has-[[data-motion-ready]]:[--sidebar-fade:120ms_ease-out]
        md:motion-safe:[transition:grid-template-columns_var(--sidebar-slide,0s)]"
      data-sidebar-collapsed={collapsed || undefined}
    >
      <SkipLink target="workspace-content" label="Skip to content" />
      <aside
        id="workspace-sidebar"
        className="bg-card md:sticky md:top-0 md:flex md:h-dvh md:min-w-0 md:flex-col md:overflow-x-hidden md:overflow-y-auto
          md:border-r md:px-3 md:pt-6 md:pb-4 sidebar-collapsed:px-2
          motion-safe:[transition:padding_var(--sidebar-slide,0s)]"
      >
        <div className="hidden md:block">
          <Link
            to="/workbench"
            className="control-focus ml-1.5 inline-flex min-h-9 max-w-[calc(100%-0.375rem)] items-center overflow-clip rounded-sm
              align-top pointer-coarse:min-h-11 [&>div]:gap-1.5 [&>div]:text-2xl/[normal] [&>div]:tracking-[-0.055em]
              [&_img]:size-8.5 [&_img]:shrink-0 [&_[data-slot=wordmark-name]]:sidebar-label"
            aria-label="Kipivo workbench"
          >
            <Wordmark logo={logo} name="Kipivo" />
          </Link>
        </div>
        <WorkspaceNav />
        <div className="mt-auto hidden border-t pt-3 md:grid">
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
          className="page-gutter @container/workspace pt-5 pb-6 outline-none md:pt-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
