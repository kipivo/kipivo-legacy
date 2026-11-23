import { Button } from "@kipivo/ui/components/button";
import { useRef, useState } from "react";

export function Recovery({
  invalid,
  retry,
  download,
  reset,
}: {
  invalid: boolean;
  retry(): void;
  download(): void;
  reset(): void;
}) {
  const [confirming, setConfirming] = useState(false);
  const start = useRef<HTMLButtonElement>(null);
  return (
    <div className="mt-4 grid justify-items-start gap-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={retry}>
          Try again
        </Button>
        {invalid && (
          <>
            <Button variant="outline" onClick={download}>
              Download saved data
            </Button>
            <Button
              ref={start}
              variant="outline"
              aria-expanded={confirming}
              onClick={() => setConfirming(true)}
            >
              Start a new board
            </Button>
          </>
        )}
      </div>
      {invalid && confirming && (
        <div role="group" aria-label="Start a new board" className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            Start a new board? A backup of your saved data will be kept in this browser.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={reset}>Back up and start new board</Button>
            <Button
              variant="outline"
              onClick={() => {
                setConfirming(false);
                start.current?.focus();
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
