import { Assembly } from "@kipivo/ui/components/assembly";
import { asMarkdown } from "fumadocs-core/server";
import type { ReactNode } from "react";

const colors = {
  coral: "var(--color-brand-coral)",
  amber: "var(--color-brand-amber)",
  // Workbench scopes its action color to the workspace. Docs uses a different primary color.
  action: "light-dark(#343a36, #d6d1c7)",
  canvas: "var(--background)",
  surface: "var(--card)",
  ink: "var(--foreground)",
};

export function GuideSwatch({
  tone,
  children,
}: {
  tone: keyof typeof colors;
  children: ReactNode;
}) {
  if (asMarkdown()) return children;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap sm:gap-2">
      <span
        aria-hidden="true"
        className="size-4 shrink-0 rounded-sm border sm:size-5"
        style={{ backgroundColor: colors[tone] }}
      />
      {children}
    </span>
  );
}

export function GuideAssembly() {
  if (asMarkdown()) return null;
  return <Assembly className="not-prose my-5 max-w-lg" />;
}

const typography = {
  page: "font-heading text-workspace-title",
  section: "text-[20px]/[26px] font-[620] tracking-[-0.035em]",
  body: "text-sm/[21px]",
  logs: "font-mono text-[13px]/[21px]",
};

export function GuideType({
  kind,
  children,
}: {
  kind: keyof typeof typography;
  children: ReactNode;
}) {
  if (asMarkdown()) return children;
  return <span className={typography[kind]}>{children}</span>;
}

export function GuideSpacing() {
  if (asMarkdown()) return null;
  return (
    <div aria-hidden="true" className="not-prose my-5 grid max-w-sm grid-cols-6 items-end gap-2">
      {[4, 8, 12, 16, 24, 32].map((size) => (
        <div key={size} className="grid justify-items-start gap-2">
          <span className="block w-full max-w-8 bg-foreground" style={{ height: size }} />
          <span className="font-mono text-xs text-muted-foreground">{size}</span>
        </div>
      ))}
    </div>
  );
}

export function GuideRadius({ size }: { size: number }) {
  if (asMarkdown()) return null;
  return (
    <span
      aria-hidden="true"
      className="me-2 inline-block h-8 w-10 border border-input bg-muted align-middle"
      style={{ borderRadius: size }}
    />
  );
}
