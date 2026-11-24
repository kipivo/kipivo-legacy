import {
  AuditIcon,
  BookBookmarkIcon,
  BookOpenIcon,
  DashboardIcon,
  FolderIcon,
  HomeIcon,
  SettingsIcon,
  ShieldUserIcon,
  SlidersHorizontalIcon,
  TerminalIcon,
  UserMultipleIcon,
  type IconComponent,
} from "@kipivo/ui/icons";
import type { Permission } from "@kipivo/rbac";
import type { FileRoutesByTo } from "@/routeTree.gen";

type DestinationPath = keyof FileRoutesByTo;

export type Destination = {
  to: DestinationPath;
  label: string;
  icon: IconComponent;
  hash?: string;
  access?: "signed-in" | Permission;
  developmentOnly?: true;
  parent?: DestinationPath;
};

const destinations = {
  workbench: { to: "/workbench", label: "Workbench", icon: DashboardIcon, access: "signed-in" },
  files: { to: "/files", label: "Files", icon: FolderIcon, access: "signed-in" },
  runs: { to: "/runs", label: "Local runs", icon: TerminalIcon, developmentOnly: true },
  settings: { to: "/settings", label: "Settings", icon: SettingsIcon, access: "signed-in" },
  administration: {
    to: "/admin",
    label: "Administration",
    icon: ShieldUserIcon,
    access: "accounts.read",
  },
  accounts: {
    to: "/admin/accounts",
    label: "Accounts",
    icon: UserMultipleIcon,
    access: "accounts.read",
    parent: "/admin",
  },
  adminConfig: {
    to: "/admin/config",
    label: "Configuration center",
    icon: SlidersHorizontalIcon,
    access: "settings.manage",
    parent: "/admin",
  },
  audit: {
    to: "/admin/audit",
    label: "Audit log",
    icon: AuditIcon,
    access: "audit.read",
    parent: "/admin",
  },
  design: { to: "/design-guide", label: "Design guide", icon: BookOpenIcon },
  guide: { to: "/", hash: "workspace-guide", label: "Workspace guide", icon: BookBookmarkIcon },
  home: { to: "/", label: "Home", icon: HomeIcon },
} satisfies Record<string, Destination>;
const pages: readonly Destination[] = Object.values(destinations);

export const workspaceDestinations = [
  destinations.workbench,
  destinations.files,
  destinations.runs,
  destinations.settings,
];
export const administrativeDestinations = [
  destinations.administration,
  destinations.accounts,
  destinations.adminConfig,
  destinations.audit,
];
export const referenceDestinations = [destinations.design, destinations.guide, destinations.home];
export const accountDestinations = [
  destinations.workbench,
  destinations.files,
  destinations.settings,
  destinations.administration,
];

export function visibleDestinations(
  items: readonly Destination[],
  permissions?: readonly Permission[],
) {
  return items.filter(({ access, developmentOnly }) => {
    if (developmentOnly && !import.meta.env.DEV) return false;
    return !access || (access === "signed-in" ? !!permissions : permissions?.includes(access));
  });
}

export function destinationLink({ to, hash }: Destination) {
  return { to, hash, activeOptions: { exact: true, includeHash: !!hash } };
}

function trimTrailingSlash(pathname: string) {
  return pathname.replace(/\/+$/, "") || "/";
}

export function isCurrentDestination(destination: Destination, pathname: string, hash: string) {
  const path = trimTrailingSlash(pathname);
  if (destination.hash && hash !== destination.hash) return false;
  return path === destination.to;
}

export function workspaceBreadcrumbs(pathname: string) {
  const trail: Destination[] = [];
  let path: string | undefined = trimTrailingSlash(pathname);
  while (path) {
    const page = pages.find(({ to, hash }) => to === path && !hash);
    if (!page || trail.includes(page)) break;
    trail.unshift(page);
    path = page.parent;
  }
  return trail;
}
