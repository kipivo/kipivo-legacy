import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { cn } from "@kipivo/ui/lib/utils";
import { useHydrated } from "@tanstack/react-router";
import { useState } from "react";
import { useLocale } from "@/features/i18n/locale";
import { CommandLine } from "./command-line";

const examples = {
  passing: {
    state: m.homeSucceeded,
    exitCode: 0,
    lines: [
      "Checking formatting…",
      "All files are correctly formatted.",
      "Lint, types and tests passed.",
    ],
    note: m.homePassNote,
  },
  failing: {
    state: m.homeFailed,
    exitCode: 1,
    lines: [
      "Checking formatting…",
      "src/example.ts needs formatting.",
      "Check stopped before the tests ran.",
    ],
    note: m.homeFailNote,
  },
} as const;

export function RunExample() {
  const locale = useLocale();
  const isZh = locale.startsWith("zh");
  const hydrated = useHydrated();
  const [choice, setChoice] = useState<keyof typeof examples>("passing");
  const example = examples[choice];
  const passing = choice === "passing";
  return (
    <section
      id="example"
      aria-labelledby="example-title"
      tabIndex={-1}
      className="grid scroll-mt-24 items-center gap-7 border-t border-border py-12 md:grid-cols-[0.85fr_1.15fr] md:gap-12 lg:py-16"
    >
      <div>
        <p className="mb-4 flex items-center gap-3 font-mono text-xs tracking-wide text-muted-foreground">
          <span aria-hidden="true" className="h-px w-6 bg-primary" />
          <span>01 · {m.homeExampleRun()}</span>
        </p>
        <h2
          id="example-title"
          className={cn(
            "text-balance text-4xl font-semibold lg:text-5xl",
            isZh
              ? "leading-[1.18] tracking-[-0.015em]"
              : "max-w-[14ch] leading-tight tracking-tight",
          )}
        >
          {m.homeReadRun()}
        </h2>
        <p className="mt-4 max-w-[38ch] leading-relaxed text-muted-foreground">
          {m.homeReadIntro()}
        </p>
        <div
          role="group"
          aria-label={m.homeOutcome()}
          className="mt-6 inline-flex flex-wrap gap-1 rounded-xl border border-border bg-muted p-1"
        >
          {(
            [
              ["passing", m.homePassingCheck(), "bg-emerald-500"],
              ["failing", m.homeFailingCheck(), "bg-destructive"],
            ] as const
          ).map(([key, label, dot]) => (
            <Button
              key={key}
              type="button"
              variant="ghost"
              disabled={!hydrated}
              aria-pressed={choice === key}
              aria-controls="example-report"
              className="h-9 gap-2 px-3 text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-xs"
              onClick={() => setChoice(key)}
            >
              <span aria-hidden="true" className={cn("size-2 rounded-full", dot)} />
              {label}
            </Button>
          ))}
        </div>
      </div>
      <figure
        id="example-report"
        className="min-w-0 overflow-hidden rounded-xl border border-border bg-card shadow-sm"
      >
        <div
          aria-hidden="true"
          className={cn(
            "h-1 w-full transition-colors",
            passing ? "bg-emerald-500" : "bg-destructive",
          )}
        />
        <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3 sm:px-6">
          <span className="font-medium">{m.homeReport()}</span>
          <span className="font-mono text-xs text-muted-foreground">local / check</span>
        </figcaption>
        <div className="p-5 sm:p-6">
          <p role="status" className="flex flex-wrap items-center justify-between gap-2">
            <strong
              className={cn(
                "inline-flex items-center gap-2.5 text-2xl tracking-tight",
                passing ? "text-emerald-700 dark:text-emerald-400" : "text-destructive",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2.5 rounded-full",
                  passing ? "bg-emerald-500" : "bg-destructive",
                )}
              />
              {example.state()}
            </strong>
            <span
              className={cn(
                "rounded-md border px-2 py-0.5 font-mono text-xs font-medium",
                passing
                  ? "border-emerald-600/25 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/25 dark:text-emerald-300"
                  : "border-destructive/25 bg-destructive/10 text-destructive",
              )}
            >
              {m.homeExitCode({ code: example.exitCode })}
            </span>
          </p>
          <div className="mt-4 overflow-hidden rounded-lg border border-plate-border bg-plate text-on-plate dark:border-white/12">
            <div className="border-b border-plate-border bg-white/[0.06] px-4 py-2.5">
              <CommandLine line="bun run kpdev check" />
            </div>
            <ol
              aria-label={m.homeSampleLogs()}
              className="space-y-1 px-4 py-3 font-mono text-[13px]/6"
            >
              {example.lines.map((line, i) => (
                <li
                  key={line}
                  className={`grid grid-cols-[2ch_minmax(0,1fr)] gap-3 text-on-plate/85 ${passing ? "last:text-emerald-300" : "last:text-brand-coral"}`}
                >
                  <span aria-hidden="true" className="text-on-plate/55 select-none">
                    0{i + 1}
                  </span>
                  <code className="wrap-anywhere">{line}</code>
                </li>
              ))}
            </ol>
          </div>
          <p className="mt-4 min-h-[3lh] text-sm leading-relaxed text-muted-foreground">
            {example.note()}
          </p>
        </div>
      </figure>
    </section>
  );
}
