import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Button } from "@kipivo/ui/components/button";
import { useRef, useState } from "react";
import type { BoardRestoreResult } from "./store";

const issues = {
  invalid: m.workbenchRestoreInvalid,
  occupied: m.workbenchRestoreOccupied,
  unavailable: m.workbenchRestoreError,
};

export function RestoreBoardButton({
  locale,
  restore,
}: {
  locale: Locale;
  restore(value: string): BoardRestoreResult;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [issue, setIssue] = useState<keyof typeof issues>();
  const options = { locale };

  return (
    <>
      <Button variant="outline" disabled={reading} onClick={() => input.current?.click()}>
        {m.workbenchRestoreBackup({}, options)}
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          setReading(true);
          setIssue(undefined);
          try {
            const result = restore(await file.text());
            if (result !== "restored") setIssue(result);
          } catch {
            setIssue("unavailable");
          } finally {
            setReading(false);
          }
        }}
      />
      {issue && (
        <p role="alert" className="order-last basis-full text-sm text-destructive">
          <span className="block max-w-[68ch]">{issues[issue]({}, options)}</span>
        </p>
      )}
    </>
  );
}
