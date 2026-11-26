import logo from "@assets/logo.svg?no-inline";
import {
  BookBookmarkIcon,
  CheckIcon,
  DashboardIcon,
  FolderIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlayIcon,
} from "@kipivo/ui/icons";
import { m } from "@kipivo/i18n/messages";
import { Wordmark } from "@kipivo/ui";
import { Button } from "@kipivo/ui/components/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@kipivo/ui/components/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@kipivo/ui/components/tooltip";
import type { Stage } from "@kipivo/workbench";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useLocale } from "../preferences/locale";

const compactViewport = "(width < 52rem)";
const sidebarPreference = "kipivo-desktop-sidebar";
export type WorkspaceSection = "overview" | "files" | Stage;

const overview = { section: "overview", label: m.workbenchTitle, icon: DashboardIcon } as const;
const sections = [
  { section: "todo", label: m.workbenchTodo, icon: FolderIcon },
  { section: "active", label: m.workbenchActive, icon: PlayIcon },
  { section: "done", label: m.workbenchDone, icon: CheckIcon },
] as const;

function subscribeToViewport(onChange: () => void) {
  const query = window.matchMedia(compactViewport);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function isCompactViewport() {
  return window.matchMedia(compactViewport).matches;
}

export function useSidebar() {
  const narrow = useSyncExternalStore(subscribeToViewport, isCompactViewport, () => false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(sidebarPreference) === "collapsed";
    } catch {
      return false;
    }
  });

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(sidebarPreference, next ? "collapsed" : "expanded");
    } catch {
      // The current window can still toggle the sidebar when storage is unavailable.
    }
  }

  return { compact: narrow || collapsed, toggle: narrow ? undefined : toggle };
}

export function WorkspaceSidebar({
  compact,
  currentSection,
  onSelectSection,
  onToggle,
  children,
}: {
  compact: boolean;
  currentSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  onToggle?: () => void;
  children: ReactNode;
}) {
  const locale = useLocale();
  const options = { locale };
  const toggleLabel = (compact ? m.homeOpenNavigation : m.homeCloseNavigation)({}, options);
  const ToggleIcon = compact ? PanelLeftOpenIcon : PanelLeftCloseIcon;

  function shortcut({ section, label, icon: Icon }: typeof overview | (typeof sections)[number]) {
    const name = label({}, options);
    return (
      <SidebarMenuItem key={section}>
        <Tooltip disabled={!compact}>
          <TooltipTrigger
            render={
              <SidebarMenuButton
                type="button"
                onClick={() => onSelectSection(section)}
                isActive={currentSection === section}
                aria-current={currentSection === section ? "location" : undefined}
                aria-label={name}
              />
            }
          >
            <Icon strokeWidth={1.7} aria-hidden="true" />
            <span className="group-data-[compact=true]/sidebar:sr-only">{name}</span>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            {name}
          </TooltipContent>
        </Tooltip>
      </SidebarMenuItem>
    );
  }

  return (
    <Sidebar compact={compact}>
      <div
        data-tauri-drag-region
        aria-hidden="true"
        className="hidden h-9 shrink-0 select-none in-data-[desktop-titlebar=overlay]:block"
      />
      <SidebarHeader data-tauri-drag-region>
        <button
          type="button"
          onClick={() => onSelectSection("overview")}
          aria-label={m.homeOpenWorkbench({}, options)}
          className="control-focus min-w-0 rounded-lg group-data-[compact=true]/sidebar:[&_[data-slot=wordmark-name]]:sr-only"
        >
          <Wordmark name="Kipivo" logo={logo} variant="framed" />
        </button>
        {onToggle && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground" />
              }
              onClick={onToggle}
              aria-label={toggleLabel}
              aria-expanded={!compact}
              aria-controls="desktop-sidebar-navigation"
            >
              <ToggleIcon aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="right">{toggleLabel}</TooltipContent>
          </Tooltip>
        )}
      </SidebarHeader>
      <SidebarContent id="desktop-sidebar-navigation" aria-label={m.workbenchBoard({}, options)}>
        <SidebarMenu>
          {shortcut(overview)}
          <SidebarMenuItem>
            <Tooltip disabled={!compact}>
              <TooltipTrigger
                render={
                  <SidebarMenuButton
                    type="button"
                    onClick={() => onSelectSection("files")}
                    isActive={currentSection === "files"}
                    aria-current={currentSection === "files" ? "page" : undefined}
                    aria-label={m.desktopFilesTitle({}, options)}
                  />
                }
              >
                <BookBookmarkIcon strokeWidth={1.7} aria-hidden="true" />
                <span className="group-data-[compact=true]/sidebar:sr-only">
                  {m.desktopFilesTitle({}, options)}
                </span>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={8}>
                {m.desktopFilesTitle({}, options)}
              </TooltipContent>
            </Tooltip>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarGroup className="mt-3 border-t pt-2">
          <SidebarGroupLabel>{m.workbenchStatus({}, options)}</SidebarGroupLabel>
          <SidebarMenu>{sections.map(shortcut)}</SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>{children}</SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
