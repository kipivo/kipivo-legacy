import { renderMarkup } from "@kipivo/i18n";
import { m } from "@kipivo/i18n/messages";
import { ChevronRightIcon, TerminalIcon } from "@kipivo/ui/icons";
import { cn } from "@kipivo/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import { CopyCommands } from "@/features/commands/copy-commands";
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
      className="scroll-mt-24 border-t border-border py-12 lg:py-18"
    >
      <div className="grid items-start gap-4 md:grid-cols-[0.63fr_1fr] md:gap-10">
        <h2
          id="quickstart-title"
          className="text-balance text-4xl leading-tight font-semibold tracking-tight lg:text-5xl"
        >
          {m.homeRunLocally()}
        </h2>
        <div>
          <p className="max-w-[63ch] leading-relaxed text-muted-foreground">
            {m.homeRunLocallyIntro()}
          </p>
          {import.meta.env.DEV && (
            <p className="mt-3 max-w-[63ch] text-sm leading-relaxed text-muted-foreground">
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
      </div>
      <div className="mt-7 grid gap-5 md:grid-cols-[0.85fr_1.15fr] md:gap-7">
        {sessions.map(({ id, terminal, note, steps }) => (
          <div key={id} data-home-scroll="" data-terminal={id} className="grid min-w-0">
            <div
              className={cn(
                "home-terminal-panel relative flex min-w-0 flex-col rounded-2xl border border-plate-border bg-plate text-on-plate dark:border-white/16",
                id === "runner" &&
                  "bg-[radial-gradient(ellipse_at_bottom_left,color-mix(in_oklab,var(--color-brand-coral)_11%,transparent),transparent_72%)]",
              )}
            >
              {id === "runner" && (
                <span
                  aria-hidden="true"
                  className="home-terminal-link pointer-events-none absolute -bottom-4 left-8 z-10 h-3 border-l border-primary/65 text-primary
                  md:top-12 md:right-[-1.375rem] md:bottom-auto md:left-auto md:h-auto md:w-4 md:border-t md:border-l-0"
                >
                  <ChevronRightIcon
                    strokeWidth={2}
                    size={12}
                    className="absolute -bottom-1 -left-[6.5px] rotate-90 md:-top-[6.5px] md:-right-1 md:bottom-auto md:left-auto md:rotate-0"
                  />
                </span>
              )}
              <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-t-[inherit] border-b border-white/14 bg-white/5 px-4 py-3 sm:px-5">
                <h3 className="flex items-center gap-2.5 font-mono text-sm font-medium">
                  <TerminalIcon size={17} aria-hidden="true" className="text-brand-coral" />
                  {terminal()}
                </h3>
                {id === "check" && <span className="text-xs text-on-plate/75">{note()}</span>}
              </div>
              <div className="relative grid gap-1 p-2 sm:px-3">
                {steps.map(({ index, title, commands }) => (
                  <div
                    key={index}
                    className="group/command grid grid-cols-[1.65rem_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-xl border border-transparent px-2 py-2.5
                    motion-safe:transition-colors has-[[data-copy-state=copied]]:border-emerald-300/30
                    has-[[data-copy-state=copied]]:bg-emerald-300/8 sm:px-3"
                  >
                    <span
                      aria-hidden="true"
                      className="row-span-2 grid size-[1.65rem] place-items-center self-start rounded-md border border-brand-coral/30 bg-brand-coral/10 font-mono text-[11px] font-medium text-brand-amber"
                    >
                      {index}
                    </span>
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 [&_textarea]:focus-visible:outline-on-plate">
                      <h4 className="text-sm font-medium text-on-plate">{title()}</h4>
                      <CopyCommands
                        title={title()}
                        commands={commands}
                        className="min-w-16 border-white/24 bg-transparent text-on-plate/85
                        hover:bg-white/10 hover:text-on-plate focus-visible:outline-on-plate dark:border-white/24 dark:bg-transparent dark:hover:bg-white/10
                        data-[copy-state=copied]:border-emerald-300/55 data-[copy-state=copied]:text-emerald-300"
                      />
                    </div>
                    <div className="grid min-w-0 gap-0.5 group-has-[[data-copy-state=failed]]/command:hidden">
                      {commands.split("\n").map((line) => (
                        <CommandLine key={line} line={line} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {id === "runner" && (
                <p className="mx-4 mb-4 mt-auto flex items-center gap-2 border-t border-white/12 pt-3 text-xs text-on-plate/75 sm:mx-5">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-brand-amber" />
                  {note()}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
