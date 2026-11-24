import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Button } from "@kipivo/ui/components/button";
import { useRef, useState } from "react";
import { RestoreBoardButton } from "./restore";
import type { BoardRestoreResult } from "./store";

export function Recovery({
  locale,
  invalid,
  retry,
  download,
  reset,
  restore,
}: {
  locale: Locale;
  invalid: boolean;
  retry(): void;
  download?: () => void;
  reset?: () => void;
  restore?: (value: string) => BoardRestoreResult;
}) {
  const [confirming, setConfirming] = useState(false);
  const start = useRef<HTMLButtonElement>(null);
  const options = { locale };
  const canReset = invalid && download && reset;
  return (
    <div className="mt-4 grid justify-items-start gap-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={retry}>
          {m.workbenchRetry({}, options)}
        </Button>
        {canReset && (
          <>
            <Button variant="outline" onClick={download}>
              {m.workbenchDownloadSavedData({}, options)}
            </Button>
            {restore && <RestoreBoardButton locale={locale} restore={restore} />}
            <Button
              ref={start}
              variant="outline"
              aria-expanded={confirming}
              onClick={() => setConfirming(true)}
            >
              {m.workbenchStartNewBoard({}, options)}
            </Button>
          </>
        )}
      </div>
      {canReset && confirming && (
        <div role="group" aria-label={m.workbenchStartNewBoard({}, options)} className="grid gap-3">
          <p className="text-sm text-muted-foreground">{m.workbenchConfirmNewBoard({}, options)}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={reset}>{m.workbenchBackupAndReset({}, options)}</Button>
            <Button
              variant="outline"
              onClick={() => {
                setConfirming(false);
                start.current?.focus();
              }}
            >
              {m.actionCancel({}, options)}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
