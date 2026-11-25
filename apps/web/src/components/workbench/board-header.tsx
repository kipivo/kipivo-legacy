import type { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import type { ComponentProps, ReactNode } from "react";

export function BoardHeader({
  title,
  description,
  action,
  scope,
}: ComponentProps<typeof WorkspacePageHeader> & { scope?: ReactNode }) {
  return (
    <header className="mb-4 min-w-0 border-b border-border pb-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3">
        <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1">
          <h1 className="flex h-9 min-w-0 items-center font-heading text-workspace-title pointer-coarse:h-11">
            {title}
          </h1>
          {scope}
        </div>
        <div className="flex min-h-9 min-w-28 justify-end pointer-coarse:min-h-11 pointer-coarse:min-w-32">
          {action}
        </div>
      </div>
      {description && (
        <p className="mt-1.5 max-w-[76ch] text-sm/5 text-muted-foreground">{description}</p>
      )}
    </header>
  );
}
