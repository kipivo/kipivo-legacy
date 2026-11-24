import { CheckIcon, MoreHorizontalIcon } from "@kipivo/ui/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@kipivo/ui/components/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@kipivo/ui/components/sidebar";
import { cn } from "@kipivo/ui/lib/utils";
import { Link, useHydrated, useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useAccountSession } from "@/features/account/session";
import {
  destinationLink,
  isCurrentDestination,
  referenceDestinations,
  visibleDestinations,
  workspaceDestinations,
  type Destination,
} from "./destinations";

const mobileLinkLimit = 4;

function WorkspaceMenuGroup({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("max-md:contents", className)}>
      <p
        className="mb-2 hidden h-[1.5em] overflow-hidden px-2.5 text-[11px]/normal font-semibold tracking-[0.055em]
        whitespace-nowrap text-muted-foreground uppercase md:block sidebar-collapsed:invisible
        sidebar-collapsed:mb-0 sidebar-collapsed:h-0 sidebar-collapsed:opacity-0
        motion-safe:[transition:height_var(--sidebar-slide,0s),margin-bottom_var(--sidebar-slide,0s),opacity_var(--sidebar-fade,0s),visibility_var(--sidebar-fade,0s)]"
      >
        {label}
      </p>
      <SidebarMenu className="max-md:contents" aria-label={label}>
        {children}
      </SidebarMenu>
    </div>
  );
}

const menuButtonClass =
  "max-md:min-h-12 max-md:flex-col max-md:justify-center max-md:gap-1 max-md:p-1 max-md:text-[11px] sidebar-collapsed:px-3.5 motion-safe:[transition:background-color_140ms_ease-out,color_140ms_ease-out,padding_var(--sidebar-slide,0s)]";

function WorkspaceLink({
  destination,
  className,
}: {
  destination: Destination;
  className?: string;
}) {
  const { label, compactLabel, icon: Icon } = destination;
  return (
    <SidebarMenuItem className={className}>
      <SidebarMenuButton
        className={menuButtonClass}
        aria-label={label}
        title={label}
        render={<Link {...destinationLink(destination)} activeProps={{ "data-active": "" }} />}
      >
        <Icon strokeWidth={1.7} aria-hidden="true" />
        {compactLabel && <span className="md:hidden">{compactLabel}</span>}
        <span className={cn("sidebar-label", compactLabel && "hidden md:inline")}>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function MoreDestinations({ destinations }: { destinations: readonly Destination[] }) {
  const hydrated = useHydrated();
  const [pathname, hash] = useLocation({
    select: (location) => [location.pathname, location.hash] as const,
    structuralSharing: true,
  });
  const current = destinations.find((item) => isCurrentDestination(item, pathname, hash));
  return (
    <SidebarMenuItem className="md:hidden">
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={!hydrated}
          render={<SidebarMenuButton className={menuButtonClass} isActive={!!current} />}
          aria-label={
            current ? `More destinations, current page: ${current.label}` : "More destinations"
          }
        >
          <MoreHorizontalIcon size={19} aria-hidden="true" />
          <span>More</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="end"
          className="w-48 pointer-coarse:[&_[data-slot=dropdown-menu-item]]:min-h-11"
        >
          {destinations.map((destination) => (
            <DropdownMenuItem
              key={`${destination.to}#${destination.hash ?? ""}`}
              render={<Link {...destinationLink(destination)} />}
            >
              <destination.icon aria-hidden="true" />
              {destination.label}
              {current === destination && <CheckIcon className="ms-auto" aria-hidden="true" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

export function WorkspaceNav() {
  const { session } = useAccountSession();
  const permissions = session.status === "signed-in" ? session.account.permissions : undefined;
  const workspace = visibleDestinations(workspaceDestinations, permissions);
  const reference = visibleDestinations(referenceDestinations, permissions);
  return (
    <nav
      aria-label="Workspace"
      className="fixed inset-x-0 bottom-0 z-5 grid auto-cols-fr grid-flow-col border-t bg-card px-2.5 pt-[5px]
        pb-[calc(5px+env(safe-area-inset-bottom))] md:static md:z-auto md:mt-9 md:block md:border-0
        md:bg-transparent md:p-0 sidebar-collapsed:mt-5 motion-safe:[transition:margin-top_var(--sidebar-slide,0s)]"
    >
      <WorkspaceMenuGroup label="Workspace">
        {workspace.map((destination, index) => (
          <WorkspaceLink
            key={destination.to}
            destination={destination}
            className={index >= mobileLinkLimit ? "max-md:hidden" : undefined}
          />
        ))}
        <MoreDestinations destinations={[...workspace.slice(mobileLinkLimit), ...reference]} />
      </WorkspaceMenuGroup>
      <WorkspaceMenuGroup
        label="Reference"
        className="max-md:hidden md:mt-8 sidebar-collapsed:mt-3 sidebar-collapsed:border-t sidebar-collapsed:pt-3 motion-safe:[transition:margin-top_var(--sidebar-slide,0s),padding-top_var(--sidebar-slide,0s)]"
      >
        {reference.map((destination) => (
          <WorkspaceLink
            key={`${destination.to}#${destination.hash ?? ""}`}
            destination={destination}
          />
        ))}
      </WorkspaceMenuGroup>
    </nav>
  );
}
