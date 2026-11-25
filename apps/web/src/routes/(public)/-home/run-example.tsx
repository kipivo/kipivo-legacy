import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { CheckIcon, CloseIcon, TerminalIcon } from "@kipivo/ui/icons";
import { cn } from "@kipivo/ui/lib/utils";
import { useHydrated } from "@tanstack/react-router";
import { useState } from "react";
import { CommandLine } from "./command-line";

const examples = {
  passing: {
    label: m.homePassingCheck,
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
    label: m.homeFailingCheck,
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

const outcomes = ["passing", "failing"] as const;

export function RunExample() {
  const hydrated = useHydrated();
  const [selection, setSelection] = useState<keyof typeof examples>();
  const outcome = selection ?? "passing";
  const example = examples[outcome];
  const passing = outcome === "passing";
  const FormatIcon = passing ? CheckIcon : CloseIcon;

  return (
    <section
      id="example"
      aria-labelledby="example-title"
      tabIndex={-1}
      className="scroll-mt-24 border-t border-border py-12 lg:py-18"
    >
      <h2
        id="example-title"
        className="text-balance text-4xl leading-tight font-semibold tracking-tight lg:text-5xl"
      >
        {m.homeReadRun()}
      </h2>
      <figure
        id="example-report"
        data-home-scroll=""
        aria-labelledby="example-report-title"
        data-outcome={outcome}
        className="mt-7 overflow-hidden rounded-2xl border border-plate-border bg-plate text-on-plate
          data-[outcome=passing]:[--report-accent:var(--color-emerald-300)]
          data-[outcome=failing]:[--report-accent:var(--color-brand-coral)] dark:border-white/16"
      >
        <figcaption className="flex flex-wrap items-center justify-between gap-3 border-b border-white/14 bg-white/5 px-4 py-3 sm:px-6">
          <span id="example-report-title" className="flex items-center gap-2.5 font-medium">
            <TerminalIcon size={18} aria-hidden="true" className="shrink-0 text-on-plate/65" />
            {m.homeReport()}
          </span>
          <div
            role="group"
            aria-label={m.homeOutcome()}
            className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-white/16 bg-black/20 p-1"
          >
            {outcomes.map((key) => (
              <Button
                key={key}
                type="button"
                variant="ghost"
                disabled={!hydrated}
                aria-pressed={outcome === key}
                aria-controls="example-output"
                className="min-h-9 gap-2 px-2.5 text-on-plate/75 hover:bg-white/10 hover:text-on-plate
                  focus-visible:outline-on-plate aria-pressed:bg-white/12 aria-pressed:text-on-plate dark:hover:bg-white/10"
                onClick={() => {
                  if (outcome !== key) setSelection(key);
                }}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full",
                    key === "passing" ? "bg-emerald-300" : "bg-brand-coral",
                  )}
                />
                {examples[key].label()}
              </Button>
            ))}
          </div>
        </figcaption>
        <div
          id="example-output"
          className="home-report-scan relative isolate grid overflow-clip md:grid-cols-[minmax(16rem,0.63fr)_1fr]"
        >
          <div
            className="grid content-start gap-5 border-b border-white/14 px-4 py-5
              bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--report-accent)_13%,transparent),transparent_75%)]
              sm:px-6 md:border-r md:border-b-0 md:py-6"
          >
            <p
              role="status"
              className="flex flex-wrap items-center gap-x-3 gap-y-2 text-(--report-accent)"
            >
              <strong className="text-2xl font-semibold tracking-tight">{example.state()}</strong>
              <span className="rounded-md border border-current/30 bg-current/5 px-2 py-0.5 font-mono text-xs font-medium">
                {m.homeExitCode({ code: example.exitCode })}
              </span>
            </p>
            <div className="relative grid gap-3 before:absolute before:inset-y-3 before:left-[11px] before:w-px before:bg-current/25 before:text-(--report-accent)">
              <div className="relative flex min-w-0 items-center gap-3 text-sm">
                <span
                  aria-hidden="true"
                  className="grid size-6 shrink-0 place-items-center rounded-md border border-current/40 bg-plate text-(--report-accent)"
                >
                  <FormatIcon size={15} strokeWidth={2} />
                </span>
                <span>
                  {m.homeRunFormatting()} <span className="sr-only">{example.state()}</span>
                </span>
              </div>
              <div
                className={cn(
                  "relative flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm",
                  !passing && "text-on-plate/65",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-md border bg-plate",
                    passing ? "border-current/40 text-(--report-accent)" : "border-white/20",
                  )}
                >
                  {passing ? (
                    <CheckIcon size={15} strokeWidth={2} />
                  ) : (
                    <span className="h-px w-2 bg-current" />
                  )}
                </span>
                <span>{m.homeRunVerification()}</span>
                {passing ? (
                  <span className="sr-only">{m.homeSucceeded()}</span>
                ) : (
                  <span className="rounded bg-white/8 px-1.5 py-0.5 text-xs">
                    {m.homeRunSkipped()}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="min-w-0 bg-black/24">
            <div className="border-b border-white/12 px-4 py-3 sm:px-6">
              <CommandLine line="bun run kpdev check" />
            </div>
            <ol
              key={outcome}
              aria-label={m.homeSampleLogs()}
              className="grid content-start gap-1 px-2 py-3 font-mono text-[13px]/6 sm:px-4"
            >
              {example.lines.map((line, index) => {
                const highlighted = index === (passing ? 2 : 1);
                return (
                  <li
                    key={line}
                    style={{ animationDelay: `${index * 65}ms` }}
                    className={cn(
                      "grid grid-cols-[2ch_minmax(0,1fr)] gap-3 rounded-md px-2 py-1 text-on-plate/85",
                      highlighted && "bg-(--report-accent)/10 text-(--report-accent)",
                      selection && "motion-safe:animate-home-log",
                    )}
                  >
                    <span aria-hidden="true" className="text-on-plate/55 select-none">
                      0{index + 1}
                    </span>
                    <code className="wrap-anywhere">{line}</code>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
        <p className="border-t border-white/14 bg-white/5 px-4 py-3 text-sm leading-relaxed text-on-plate/75 sm:px-6">
          {example.note()}
        </p>
      </figure>
    </section>
  );
}
