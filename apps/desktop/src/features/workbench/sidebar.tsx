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
import { useEffect, useState, type ReactNode } from "react";
import { useLocale } from "../preferences/locale";
import { useCompactViewport } from "../preferences/use-compact-viewport";
import { useSidebarLayout } from "./use-preferences";

export type WorkspaceSection = "overview" | "files" | Stage;

const overview = { section: "overview", label: m.workbenchTitle, icon: DashboardIcon } as const;
const sections = [
  { section: "todo", label: m.workbenchTodo, icon: FolderIcon },
  { section: "active", label: m.workbenchActive, icon: PlayIcon },
  { section: "done", label: m.workbenchDone, icon: CheckIcon },
] as const;

export function useSidebar(allowNarrowToggle: boolean) {
  const narrow = useCompactViewport();
  const [sidebarLayout, setSidebarLayout] = useSidebarLayout();
  const [expandedWhileNarrow, setExpandedWhileNarrow] = useState(false);
  const collapsed = sidebarLayout === "collapsed";

  useEffect(() => {
    if (!narrow) setExpandedWhileNarrow(false);
  }, [narrow]);

  function toggle() {
    if (narrow) {
      setExpandedWhileNarrow((expanded) => !expanded);
      return;
    }
    setSidebarLayout(collapsed ? "expanded" : "collapsed");
  }

  return {
    compact: narrow ? !expandedWhileNarrow : collapsed,
    toggle: narrow && !allowNarrowToggle ? undefined : toggle,
  };
}

export function SidebarToggle({
  compact,
  onToggle,
  tooltipSide,
}: {
  compact: boolean;
  onToggle: () => void;
  tooltipSide: "bottom" | "right";
}) {
  const { locale } = useLocale();
  const label = (compact ? m.homeOpenNavigation : m.homeCloseNavigation)({}, { locale });
  const Icon = compact ? PanelLeftOpenIcon : PanelLeftCloseIcon;

  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground" />}
        onClick={onToggle}
        aria-label={label}
        aria-expanded={!compact}
        aria-controls="desktop-sidebar-navigation"
      >
        <Icon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side={tooltipSide}>{label}</TooltipContent>
    </Tooltip>
  );
}

export function WorkspaceSidebar({
  compact,
  currentSection,
  onSelectSection,
  toggleButton,
  children,
}: {
  compact: boolean;
  currentSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  toggleButton: ReactNode;
  children: ReactNode;
}) {
  const { locale } = useLocale();
  const options = { locale };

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
    <Sidebar
      compact={compact}
      className="in-data-[desktop-titlebar=overlay]:top-11 in-data-[desktop-titlebar=overlay]:h-[calc(100dvh-2.75rem)]"
    >
      <SidebarHeader data-tauri-drag-region>
        <button
          type="button"
          onClick={() => onSelectSection("overview")}
          aria-label={m.homeOpenWorkbench({}, options)}
          className="control-focus min-w-0 rounded-lg group-data-[compact=true]/sidebar:[&_[data-slot=wordmark-name]]:sr-only"
        >
          <Wordmark name="Kipivo" logo={logo} variant="framed" />
        </button>
        {toggleButton}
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
