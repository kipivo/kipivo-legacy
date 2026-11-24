import { CheckIcon, MoreHorizontalIcon } from "@kipivo/ui/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@kipivo/ui/components/dropdown-menu";
import {
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@kipivo/ui/components/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@kipivo/ui/components/tooltip";
import { cn } from "@kipivo/ui/lib/utils";
import { Link, useHydrated, useLocation } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";
import { useAccountSession } from "@/features/account/session";
import { useLocale } from "@/features/i18n/locale";
import {
  administrativeDestinations,
  destinationLink,
  isCurrentDestination,
  referenceDestinations,
  visibleDestinations,
  workspaceDestinations,
  type NavigationDestination,
} from "./destinations";
import { useSidebarStore } from "./sidebar-store";

const mobileLinkLimit = 4;
const desktopGroupClass = "max-md:hidden md:mt-3 md:border-t md:pt-2 sidebar-collapsed:mt-2";

type DestinationGroup = { label: string; destinations: readonly NavigationDestination[] };

function destinationAnchor(destination: NavigationDestination) {
  if ("href" in destination) return <a href={destination.href} />;
  return <Link {...destinationLink(destination)} activeProps={{ "data-active": "" }} />;
}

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
    <SidebarGroup className={cn("max-md:contents md:shrink-0", className)}>
      <SidebarGroupLabel className="hidden px-2 pb-1.5 text-[11px] font-semibold tracking-[0.045em] uppercase md:block sidebar-collapsed:sr-only">
        {label}
      </SidebarGroupLabel>
      <SidebarMenu className="gap-0.5 max-md:contents" aria-label={label}>
        {children}
      </SidebarMenu>
    </SidebarGroup>
  );
}

const menuButtonClass =
  "max-md:min-h-12 max-md:flex-col max-md:justify-center max-md:gap-1 max-md:p-1 max-md:text-[11px] md:min-h-9 md:gap-1.5 md:px-2 md:py-1 md:text-[13px] md:pointer-coarse:min-h-11 sidebar-collapsed:justify-center sidebar-collapsed:px-0 motion-safe:transition-colors forced-colors:data-active:[outline:1px_solid_currentColor]";

function WorkspaceLink({
  destination,
  compact,
  className,
}: {
  destination: NavigationDestination;
  compact: boolean;
  className?: string;
}) {
  const { label, icon: Icon } = destination;
  return (
    <SidebarMenuItem className={className}>
      <Tooltip disabled={!compact}>
        <TooltipTrigger
          render={
            <SidebarMenuButton
              className={menuButtonClass}
              aria-label={label}
              render={destinationAnchor(destination)}
            />
          }
        >
          <Icon strokeWidth={1.7} aria-hidden="true" />
          <span className="sidebar-label sidebar-collapsed:absolute">{label}</span>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={8} className="max-md:hidden">
          {label}
        </TooltipContent>
      </Tooltip>
    </SidebarMenuItem>
  );
}

function MoreDestinations({
  groups,
  current,
}: {
  groups: DestinationGroup[];
  current?: NavigationDestination;
}) {
  const hydrated = useHydrated();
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
          className="w-56 max-w-(--available-width) overscroll-contain scroll-py-1"
        >
          {groups.map(({ label, destinations }) => (
            <DropdownMenuGroup
              key={label}
              className="not-first:mt-1 not-first:border-t not-first:pt-1"
            >
              <DropdownMenuLabel className="px-2">{label}</DropdownMenuLabel>
              {destinations.map((destination) => (
                <DropdownMenuItem
                  key={"href" in destination ? destination.href : destination.to}
                  className="min-h-11 cursor-pointer gap-2 px-2 aria-[current=page]:font-semibold"
                  render={destinationAnchor(destination)}
                >
                  <destination.icon strokeWidth={1.7} aria-hidden="true" />
                  {destination.label}
                  {current === destination && <CheckIcon className="ms-auto" aria-hidden="true" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

export function WorkspaceNav() {
  const { session } = useAccountSession();
  const locale = useLocale();
  const permissions = session.status === "signed-in" ? session.account.permissions : undefined;
  const compact = useSidebarStore((state) => state.collapsed);
  const ref = useRef<HTMLElement>(null);
  const pathname = useLocation({ select: (location) => location.pathname });
  const workspace = visibleDestinations(workspaceDestinations, permissions);
  const secondary = [
    { label: "Manage", destinations: visibleDestinations(administrativeDestinations, permissions) },
    { label: "Reference", destinations: referenceDestinations(locale) },
  ].filter(({ destinations }) => destinations.length);
  const more = [
    { label: "Workspace", destinations: workspace.slice(mobileLinkLimit) },
    ...secondary,
  ].filter(({ destinations }) => destinations.length);
  const currentInMore = more
    .flatMap(({ destinations }) => destinations)
    .find((destination) => isCurrentDestination(destination, pathname));

  useEffect(() => {
    const nav = ref.current;
    if (!nav) return;

    const revealCurrent = () => {
      if (nav.scrollHeight <= nav.clientHeight) return;
      nav.querySelector('[aria-current="page"]')?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    };

    revealCurrent();
    let height = nav.clientHeight;
    const observer = new ResizeObserver(() => {
      if (nav.clientHeight === height) return;
      height = nav.clientHeight;
      revealCurrent();
    });
    observer.observe(nav);
    return () => observer.disconnect();
  }, [pathname, permissions]);

  return (
    <SidebarContent
      ref={ref}
      aria-label="Workspace"
      className="fixed inset-x-0 bottom-0 z-5 grid auto-cols-fr grid-flow-col border-t bg-card px-2.5 pt-[5px]
        pb-[calc(5px+env(safe-area-inset-bottom))] max-md:overflow-visible md:static md:z-auto md:block md:border-0
        md:bg-transparent md:px-2.5 md:py-1 md:scroll-py-1 md:[scrollbar-width:thin] sidebar-collapsed:px-1"
    >
      <WorkspaceMenuGroup label="Workspace">
        {workspace.map((destination, index) => (
          <WorkspaceLink
            key={destination.to}
            destination={destination}
            compact={compact}
            className={index >= mobileLinkLimit ? "max-md:hidden" : undefined}
          />
        ))}
        <MoreDestinations groups={more} current={currentInMore} />
      </WorkspaceMenuGroup>
      {secondary.map(({ label, destinations }) => (
        <WorkspaceMenuGroup key={label} label={label} className={desktopGroupClass}>
          {destinations.map((destination) => (
            <WorkspaceLink
              key={"href" in destination ? destination.href : destination.to}
              destination={destination}
              compact={compact}
            />
          ))}
        </WorkspaceMenuGroup>
      ))}
    </SidebarContent>
  );
}
