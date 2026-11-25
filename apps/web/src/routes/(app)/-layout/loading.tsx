import { m } from "@kipivo/i18n/messages";
import { cn } from "@kipivo/ui/lib/utils";

export function WorkspaceLoading({
  label = m.workspaceLoading(),
  variant = "page",
}: {
  label?: string;
  variant?: "page" | "board" | "list";
}) {
  return (
    <div
      role="status"
      data-slot="workspace-loading"
      className={variant === "list" ? "space-y-3 p-4" : "space-y-3"}
    >
      <p className="text-sm text-muted-foreground">{label}</p>
      {variant === "board" ? (
        <div aria-hidden="true" className="space-y-3 motion-safe:animate-pulse">
          <div className="grid grid-cols-[2fr_1fr] gap-3 workspace-compact:grid-cols-1">
            <div className="h-24 rounded-panel bg-muted" />
            <div className="rounded-panel border bg-card p-4 workspace-compact:py-2">
              <div className="h-3 w-1/3 rounded bg-muted" />
              <div className="mt-3 h-2 rounded bg-muted" />
            </div>
          </div>
          <div className="flex h-10 items-center justify-between gap-4 pt-2">
            <div className="h-4 w-24 rounded bg-muted" />
            <div className="h-7 w-1/3 max-w-52 rounded-control bg-muted" />
          </div>
          <div className="grid grid-cols-3 gap-3 workspace-compact:grid-cols-1">
            {["todo", "active", "done"].map((lane) => (
              <div key={lane} className="space-y-3 rounded-panel border bg-card p-3">
                <div className="h-3 w-1/3 rounded bg-muted" />
                <div className="h-10 rounded-control bg-muted" />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div
          aria-hidden="true"
          className={cn(
            "space-y-4 motion-safe:animate-pulse",
            variant !== "list" && "rounded-panel border bg-card p-4",
          )}
        >
          <div className="h-3 w-2/5 max-w-64 rounded bg-muted" />
          <div className="h-3 w-3/4 max-w-xl rounded bg-muted" />
          <div className="h-3 w-1/2 max-w-sm rounded bg-muted" />
        </div>
      )}
    </div>
  );
}

// A pending child renders inside the persistent workspace frame.
export const workspacePending = {
  pendingComponent: WorkspaceLoading,
  pendingMs: 200,
  pendingMinMs: 150,
};
