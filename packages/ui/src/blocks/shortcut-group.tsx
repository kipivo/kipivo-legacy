import { formatForDisplay, type HotkeyChord } from "@tanstack/hotkeys";
import { useId, type ReactNode } from "react";

type ShortcutGroupProps = {
  title: string;
  shortcuts: ReadonlyArray<
    { id?: string; label: string; description?: string } & (
      | { shortcut: HotkeyChord }
      | { controls: ReactNode }
    )
  >;
};

export function ShortcutGroup({ title, shortcuts }: ShortcutGroupProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="mb-2 px-1 text-xs font-semibold text-foreground">
        {title}
      </h2>
      <dl className="@container/shortcut-row divide-y divide-border/70 rounded-xl bg-muted/55 px-3 sm:px-4">
        {shortcuts.map((row) => (
          <div
            key={row.id ?? row.label}
            className="flex flex-col gap-2 py-3 @min-[24rem]/shortcut-row:flex-row @min-[24rem]/shortcut-row:items-center @min-[24rem]/shortcut-row:justify-between @min-[24rem]/shortcut-row:gap-4"
          >
            <dt className="min-w-0">
              <span className="font-medium">{row.label}</span>
              {row.description && (
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {row.description}
                </span>
              )}
            </dt>
            <dd className="min-w-0 @min-[24rem]/shortcut-row:max-w-1/2">
              {"controls" in row ? row.controls : <ShortcutKey shortcut={row.shortcut} />}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ShortcutKey({ shortcut }: { shortcut: HotkeyChord }) {
  return (
    <kbd className="inline-block rounded-md border bg-background px-1.5 py-0.5 font-mono text-xs whitespace-nowrap">
      {formatForDisplay(shortcut)}
    </kbd>
  );
}
