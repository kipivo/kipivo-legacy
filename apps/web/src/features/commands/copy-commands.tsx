import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { Textarea } from "@kipivo/ui/components/textarea";
import { CheckIcon } from "@kipivo/ui/icons";
import { copyText } from "@kipivo/ui/lib/clipboard";
import { useHydrated } from "@tanstack/react-router";
import { useCallback, useEffect, useId, useRef, useState } from "react";

interface CopyCommandsProps {
  title: string;
  commands: string;
  className?: string;
}

const copiedResetMs = 2500;

export function CopyCommands({ title, commands, className }: CopyCommandsProps) {
  const hydrated = useHydrated();
  const [result, setResult] = useState<"copied" | "failed">();
  const pending = useRef(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const manualCopyRef = useRef<HTMLTextAreaElement>(null);
  const activationFocus = useRef<Element | null>(null);
  const statusId = useId();

  const focusManualCopy = useCallback(() => {
    const field = manualCopyRef.current;
    if (field && field.ownerDocument.activeElement === activationFocus.current) {
      field.focus();
      field.select();
    }
  }, []);

  useEffect(() => {
    return () => {
      if (resetTimer.current !== null) clearTimeout(resetTimer.current);
    };
  }, []);

  useEffect(() => {
    if (result === "failed") focusManualCopy();
  }, [result, focusManualCopy]);

  async function handleCopy() {
    const button = buttonRef.current;
    if (pending.current || !button) return;
    pending.current = true;
    activationFocus.current = button.ownerDocument.activeElement;

    const status = await copyText(commands);
    pending.current = false;
    if (!buttonRef.current) return;

    if (resetTimer.current !== null) clearTimeout(resetTimer.current);
    if (status === "failed" && result === "failed") focusManualCopy();
    setResult(status);
    resetTimer.current =
      status === "copied"
        ? setTimeout(() => {
            resetTimer.current = null;
            setResult(undefined);
          }, copiedResetMs)
        : null;
  }

  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant="outline"
        size="sm"
        disabled={!hydrated}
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
      <span
        id={statusId}
        role="status"
        className={result === "failed" ? "basis-full text-xs" : "sr-only"}
      >
        {result === "copied" && m.commandsCopiedStatus()}
        {result === "failed" && m.commandsCopyFailed()}
      </span>
      {result === "failed" && (
        <Textarea
          ref={manualCopyRef}
          readOnly
          rows={commands.split("\n").length}
          value={commands}
          aria-label={m.commandsManualCopyLabel({ title })}
          aria-describedby={statusId}
          className="min-h-0 resize-none border-current/25 bg-transparent font-mono leading-relaxed dark:bg-transparent"
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </>
  );
}
