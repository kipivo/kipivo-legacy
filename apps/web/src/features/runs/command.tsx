import { m } from "@kipivo/i18n/messages";
import { CheckIcon } from "@kipivo/ui/icons";
import { Button } from "@kipivo/ui/components/button";
import { copyText } from "@kipivo/ui/lib/clipboard";
import { useEffect, useRef, useState } from "react";

interface CommandProps {
  title: string;
  commands: string;
}

const copiedResetMs = 2500;

export function CopyCommands({
  title,
  commands,
  className,
}: CommandProps & { className?: string }) {
  const [result, setResult] = useState<"copied" | "failed">();
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimer.current !== null) clearTimeout(resetTimer.current);
    };
  }, []);

  async function handleCopy() {
    if (resetTimer.current !== null) {
      clearTimeout(resetTimer.current);
      resetTimer.current = null;
    }
    const status = await copyText(commands);
    setResult(status);
    if (status === "copied") {
      resetTimer.current = setTimeout(() => {
        resetTimer.current = null;
        setResult(undefined);
      }, copiedResetMs);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={m.copyCommandsLabel({ title })}
        data-copy-state={result}
        className={className}
        onClick={() => void handleCopy()}
      >
        {result === "copied" ? (
          <>
            <CheckIcon strokeWidth={2} aria-hidden="true" className="size-3.5" />
            <span>{m.commandsCopied()}</span>
          </>
        ) : (
          <span>{m.copyCommands()}</span>
        )}
      </Button>
      <span role="status" className={result === "failed" ? "basis-full text-xs" : "sr-only"}>
        {result === "copied" && m.commandsCopiedStatus()}
        {result === "failed" && m.commandsCopyFailed()}
      </span>
    </>
  );
}

export function RunCommand({ title, commands }: CommandProps) {
  return (
    <div className="mt-3 rounded-lg bg-muted px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <pre className="min-w-0 whitespace-pre-wrap break-all py-1 font-mono text-sm leading-relaxed">
          <code>{commands}</code>
        </pre>
        <CopyCommands title={title} commands={commands} />
      </div>
    </div>
  );
}
