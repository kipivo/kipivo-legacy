import { m } from "@kipivo/i18n/messages";
import { ChevronDownIcon } from "@kipivo/ui/icons";
import { useState } from "react";

const questions = [
  ["hosted", m.homeHostedQuestion, m.homeHostedAnswer],
  ["restart", m.homeRestartQuestion, m.homeRestartAnswer],
  ["accounts", m.homeAccountsQuestion, m.homeAccountsAnswer],
  ["phone", m.homePhoneQuestion, m.homePhoneAnswer],
] as const;

export function WorkspaceGuide() {
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({ hosted: true });

  return (
    <section
      id="workspace-guide"
      aria-labelledby="guide-title"
      tabIndex={-1}
      className="grid scroll-mt-24 items-start gap-7 border-t border-border py-12 md:grid-cols-[0.85fr_1.15fr] md:gap-12 lg:py-16"
    >
      <div>
        <p className="mb-4 flex items-center gap-3 font-mono text-xs tracking-wide text-muted-foreground">
          <span aria-hidden="true" className="h-px w-6 bg-primary" />
          <span>03 · {m.homeGuide()}</span>
        </p>
        <h2
          id="guide-title"
          className="text-balance text-4xl font-semibold tracking-tight lg:text-5xl"
        >
          {m.homeGuide()}
        </h2>
        <p className="mt-4 max-w-[34ch] leading-relaxed text-muted-foreground">
          {m.homeGuideIntro()}
        </p>
      </div>
      <div className="divide-y divide-border border-y border-border">
        {questions.map(([id, question, answer]) => (
          <details
            key={id}
            open={Boolean(openItems[id])}
            onToggle={(event) => {
              const next = event.currentTarget.open;
              setOpenItems((prev) => (Boolean(prev[id]) === next ? prev : { ...prev, [id]: next }));
            }}
            className="group"
          >
            <summary className="control-focus -mx-2 flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg px-2 py-4 font-semibold transition-colors hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
              <span>{question()}</span>
              <ChevronDownIcon
                strokeWidth={2}
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-200 group-open:rotate-180 group-open:text-primary"
              />
            </summary>
            <p className="max-w-[62ch] pb-5 text-sm leading-relaxed text-muted-foreground">
              {answer()}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
