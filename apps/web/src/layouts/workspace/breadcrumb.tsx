import { ChevronRightIcon, FolderIcon } from "@kipivo/ui/icons";
import { Link, useLocation } from "@tanstack/react-router";
import { destinationLink, workspaceBreadcrumbs } from "@/features/workspace/destinations";

export function WorkspaceBreadcrumb() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const trail = workspaceBreadcrumbs(pathname);

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <li className="shrink-0">
          <Link
            to="/"
            activeOptions={{ exact: true }}
            className="control-focus inline-flex items-center gap-1.5 rounded-sm hover:text-foreground"
          >
            <FolderIcon size={14} aria-hidden="true" />
            Kipivo
          </Link>
        </li>
        {trail.map((destination, index) => (
          <li key={destination.to} className="flex min-w-0 items-center gap-1.5">
            <ChevronRightIcon size={12} className="shrink-0" aria-hidden="true" />
            {index < trail.length - 1 ? (
              <Link
                {...destinationLink(destination)}
                activeOptions={{ exact: true }}
                className="control-focus truncate rounded-sm hover:text-foreground"
              >
                {destination.label}
              </Link>
            ) : (
              <span aria-current="page" className="truncate text-foreground">
                {destination.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
