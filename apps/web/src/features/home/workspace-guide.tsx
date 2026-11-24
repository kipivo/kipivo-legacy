import { m } from "@kipivo/i18n/messages";
import { ChevronDownIcon } from "@kipivo/ui/icons";
import { useState } from "react";

const questionGroups = [
  [
    ["hosted", m.homeHostedQuestion, m.homeHostedAnswer],
    ["restart", m.homeRestartQuestion, m.homeRestartAnswer],
  ],
  [
    ["accounts", m.homeAccountsQuestion, m.homeAccountsAnswer],
    ["phone", m.homePhoneQuestion, m.homePhoneAnswer],
  ],
] as const;

export function WorkspaceGuide() {
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({ hosted: true });

  return (
    <section
      id="workspace-guide"
      aria-labelledby="guide-title"
      tabIndex={-1}
      className="scroll-mt-24 border-t border-border py-12 lg:py-18"
    >
      <h2
        id="guide-title"
        className="text-balance text-4xl leading-tight font-semibold tracking-tight md:text-center lg:text-5xl"
      >
        {m.homeGuide()}
      </h2>
      <div className="mt-7 grid gap-2 md:grid-cols-2 md:gap-5">
        {questionGroups.map((questions) => (
          <div key={questions[0][0]} className="grid content-start gap-2">
            {questions.map(([id, question, answer]) => (
              <details
                key={id}
                open={Boolean(openItems[id])}
                onToggle={(event) => {
                  const next = event.currentTarget.open;
                  setOpenItems((prev) =>
                    Boolean(prev[id]) === next ? prev : { ...prev, [id]: next },
                  );
                }}
                className="home-guide-disclosure group rounded-xl border border-border bg-card open:border-primary/50 open:bg-primary/5 motion-safe:transition-colors"
              >
                <summary className="control-focus flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 rounded-[inherit] px-4 py-3.5 font-semibold hover:text-primary sm:px-5 [&::-webkit-details-marker]:hidden">
                  <span>{question()}</span>
                  <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border text-muted-foreground group-open:border-primary/40 group-open:text-primary">
                    <ChevronDownIcon
                      strokeWidth={2}
                      aria-hidden="true"
                      className="size-4 group-open:rotate-180 motion-safe:transition-transform motion-safe:duration-200"
                    />
                  </span>
                </summary>
                <p className="max-w-[64ch] px-4 pb-5 text-sm leading-relaxed text-muted-foreground group-open:motion-safe:animate-home-answer sm:px-5">
                  {answer()}
                </p>
              </details>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
