import type * as React from "react";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";

function Sidebar({
  compact = false,
  className,
  ...props
}: React.ComponentProps<"aside"> & { compact?: boolean }) {
  return (
    <aside
      data-slot="sidebar"
      data-compact={compact || undefined}
      className={cn(
        "group/sidebar sticky top-0 flex h-dvh w-[var(--sidebar-width,12.75rem)] min-w-0 flex-col gap-4 border-e bg-card px-3 pt-4 pb-3 data-[compact=true]:w-[var(--sidebar-width-icon,3.5rem)] data-[compact=true]:gap-3 data-[compact=true]:px-1.5 data-[compact=true]:pt-3",
        className,
      )}
      {...props}
    />
  );
}

function SidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-header"
      className={cn(
        "flex shrink-0 items-center justify-between gap-2 group-data-[compact=true]/sidebar:flex-col group-data-[compact=true]/sidebar:justify-start",
        className,
      )}
      {...props}
    />
  );
}

function SidebarContent({ className, ...props }: React.ComponentProps<"nav">) {
  return (
    <nav
      data-slot="sidebar-content"
      className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain py-1", className)}
      {...props}
    />
  );
}

function SidebarGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="sidebar-group" className={cn("flex min-w-0 flex-col", className)} {...props} />
  );
}

function SidebarGroupLabel({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="sidebar-group-label"
      className={cn(
        "px-3 pb-1 text-xs font-medium text-muted-foreground group-data-[compact=true]/sidebar:sr-only",
        className,
      )}
      {...props}
    />
  );
}

function SidebarFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-footer"
      className={cn("min-w-0 shrink-0 border-t pt-2", className)}
      {...props}
    />
  );
}

function SidebarMenu({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn("flex w-full min-w-0 flex-col gap-1", className)}
      {...props}
    />
  );
}

function SidebarMenuItem({ className, ...props }: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="sidebar-menu-item"
      data-sidebar="menu-item"
      className={cn("group/menu-item relative", className)}
      {...props}
    />
  );
}

function SidebarMenuButton({
  render,
  isActive = false,
  className,
  ...props
}: useRender.ComponentProps<"button"> & { isActive?: boolean }) {
  return useRender({
    defaultTagName: "button",
    render,
    state: { slot: "sidebar-menu-button", sidebar: "menu-button", active: isActive },
    props: mergeProps<"button">(
      {
        className: cn(
          "peer/menu-button control-focus flex min-h-10.5 w-full min-w-0 items-center gap-2 overflow-hidden rounded-lg px-3 py-2 text-left text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 data-active:bg-[var(--sidebar-accent,var(--muted))] data-active:font-semibold data-active:text-foreground group-data-[compact=true]/sidebar:justify-center group-data-[compact=true]/sidebar:px-0 pointer-coarse:min-h-11 [&_svg]:size-4.5 [&_svg]:shrink-0 [&>span:last-child]:truncate",
          className,
        ),
      },
      props,
    ),
  });
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
};
