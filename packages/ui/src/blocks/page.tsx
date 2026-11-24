import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";

export function Page({ className, ...props }: ComponentProps<"main">) {
  return <main className={cn("page-gutter py-12 sm:py-16", className)} {...props} />;
}

export function WorkspacePageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="mb-4 min-w-0 border-b border-border pb-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h1 className="min-w-0 font-heading text-workspace-title text-balance">{title}</h1>
        {action && <div className="flex max-w-full flex-wrap items-center gap-2">{action}</div>}
      </div>
      {description && (
        <p className="mt-1.5 max-w-[76ch] text-sm/5 text-muted-foreground">{description}</p>
      )}
    </header>
  );
}

export function PageTitle({
  scale = "page",
  className,
  ...props
}: ComponentProps<"h1"> & {
  scale?: "page" | "display";
}) {
  return (
    <h1
      className={cn(
        "font-heading font-bold text-balance",
        scale === "display"
          ? "max-w-[12ch] text-[clamp(3.25rem,9vw,7.5rem)] leading-[0.98] tracking-[-0.065em]"
          : "text-[clamp(2rem,4.5vw,3.5rem)] leading-[1.05] tracking-[-0.045em]",
        className,
      )}
      {...props}
    />
  );
}
