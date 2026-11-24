import { renderMarkup } from "@kipivo/i18n";
import { m } from "@kipivo/i18n/messages";
import { TerminalIcon } from "@kipivo/ui/icons";
import { Link } from "@tanstack/react-router";
import { CopyCommands } from "@/features/runs/command";
import { CommandLine } from "./command-line";

const sessions = [
  {
    id: "runner",
    terminal: m.homeTerminalOne,
    note: m.homeKeepOpen,
    steps: [{ index: "01", title: m.homeStartRunner, commands: "bun run kpdev runner serve" }],
  },
  {
    id: "check",
    terminal: m.homeTerminalTwo,
    note: m.homeSameCheckout,
    steps: [
      { index: "02", title: m.homeSubmitCheck, commands: "id=$(bun run kpdev runner run check)" },
      {
        index: "03",
        title: m.homeReadResult,
        commands: 'bun run kpdev runner status "$id"\nbun run kpdev runner logs "$id"',
      },
    ],
  },
];

export function Quickstart() {
  return (
    <section
      id="quickstart"
      aria-labelledby="quickstart-title"
      tabIndex={-1}
      className="grid scroll-mt-24 items-start gap-7 border-t border-border py-12 md:grid-cols-[0.85fr_1.15fr] md:gap-12 lg:py-16"
    >
      <div>
        <p className="mb-4 flex items-center gap-3 font-mono text-xs tracking-wide text-muted-foreground">
          <span aria-hidden="true" className="h-px w-6 bg-primary" />
          <span>02 · {m.homeQuickstart()}</span>
        </p>
        <h2
          id="quickstart-title"
          className="text-balance text-4xl font-semibold tracking-tight lg:text-5xl"
        >
          {m.homeRunLocally()}
        </h2>
        <p className="mt-4 max-w-[38ch] leading-relaxed text-muted-foreground">
          {m.homeRunLocallyIntro()}
        </p>
        {import.meta.env.DEV && (
          <p className="mt-4 max-w-[38ch] text-sm leading-relaxed text-muted-foreground">
            {renderMarkup(m.homeLocalRunsHint(), {
              link: (text) => (
                <Link
                  to="/runs"
                  className="control-focus rounded-sm text-foreground underline underline-offset-4"
                >
                  {text}
                </Link>
              ),
            })}
          </p>
        )}
      </div>
      <div className="grid min-w-0 gap-4">
        {sessions.map(({ id, terminal, note, steps }) => (
          <div
            key={id}
            className="min-w-0 overflow-hidden rounded-xl border border-plate-border bg-plate text-on-plate shadow-sm dark:border-white/12 dark:bg-[#17171a]"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-plate-border bg-white/[0.06] px-4 py-2.5 sm:px-5">
              <h3 className="flex items-center gap-2 font-mono text-xs font-medium">
                <TerminalIcon size={15} aria-hidden="true" className="text-brand-coral" />
                {terminal()}
              </h3>
              <span className="text-xs text-on-plate/65">{note()}</span>
            </div>
            <div className="divide-y divide-plate-border">
              {steps.map(({ index, title, commands }) => (
                <div key={commands} className="px-4 py-3.5 sm:px-5">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[11px] leading-none text-brand-amber"
                      >
                        {index}
                      </span>
                      <h4 className="text-xs font-medium text-on-plate/75">{title()}</h4>
                    </div>
                    <CopyCommands
                      title={title()}
                      commands={commands}
                      className="min-w-14 border-white/20 bg-transparent text-on-plate/80 hover:bg-white/10 hover:text-on-plate focus-visible:outline-on-plate dark:border-white/20 dark:bg-transparent dark:hover:bg-white/10"
                    />
                  </div>
                  {commands.split("\n").map((line) => (
                    <CommandLine key={line} line={line} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
