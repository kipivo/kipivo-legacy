import { runId, runList, type RunSummary } from "@kipivo/runtime/runs";
import { Button } from "@kipivo/ui/components/button";
import { NativeSelect, NativeSelectOption } from "@kipivo/ui/components/native-select";
import { ArrowUpRightIcon } from "@kipivo/ui/icons";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { formatRunTime } from "@/features/runs/format";
import { isLocalRunnerHost } from "@/features/runs/is-local-host";
import { runStatusLabels } from "@/features/runs/status";

type BoardScope = ["guest"] | ["account", string] | ["team", string, string];
const runLinkStyle =
  "control-focus inline-flex w-fit items-center gap-1 rounded-sm font-medium underline underline-offset-4";

export function localCheckDetails(scope: BoardScope) {
  if (
    !import.meta.env.DEV ||
    typeof window === "undefined" ||
    !isLocalRunnerHost(window.location.hostname)
  )
    return;
  return (taskId: string) => {
    const key = `kipivo.task-run.v1:${JSON.stringify([...scope, taskId])}`;
    return <LocalCheck key={key} storageKey={key} />;
  };
}

function RunPicker({ linked, onLink }: { linked?: string; onLink(id: string): void }) {
  const [runs, setRuns] = useState<RunSummary[] | "loading" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/local/runs", { signal: controller.signal });
        if (!response.ok) throw new Error("Runner unavailable");
        const list = runList.parse(await response.json());
        if (!controller.signal.aborted) setRuns(list);
      } catch {
        if (!controller.signal.aborted) setRuns("error");
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  if (runs === "loading") return <p role="status">Loading recent checks…</p>;
  if (runs === "error" || !runs.length) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span role="status">
          {runs === "error" ? "Could not load local checks." : "No local checks yet."}
        </span>
        <Link to="/runs" target="_blank" rel="noopener noreferrer" className={runLinkStyle}>
          Open local runs
          <ArrowUpRightIcon aria-hidden="true" className="size-4" />
          <span className="sr-only">(opens in a new tab)</span>
        </Link>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setRuns("loading");
            setAttempt((value) => value + 1);
          }}
        >
          Refresh checks
        </Button>
      </div>
    );
  }
  return (
    <NativeSelect
      aria-label="Choose a local check"
      className="w-full"
      value={runs.some((run) => run.id === linked) ? linked : ""}
      onChange={(event) => onLink(event.currentTarget.value)}
    >
      <NativeSelectOption value="" disabled>
        Choose a recent check
      </NativeSelectOption>
      {runs.map((run) => (
        <NativeSelectOption key={run.id} value={run.id}>
          {formatRunTime(run.createdAt, "en")} · {runStatusLabels[run.status]} ·{" "}
          {run.id.slice(0, 8)}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

function LocalCheck({ storageKey }: { storageKey: string }) {
  const [linked, setLinked] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [storageError, setStorageError] = useState("");
  useEffect(() => {
    function read() {
      try {
        setLinked(runId.safeParse(localStorage.getItem(storageKey)).data);
        setStorageError("");
      } catch {
        setStorageError("Browser storage is unavailable.");
      }
    }
    function sync(event: StorageEvent) {
      if (event.key === null || event.key === storageKey) read();
    }
    read();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [storageKey]);

  function save(id?: string) {
    try {
      if (id) localStorage.setItem(storageKey, id);
      else localStorage.removeItem(storageKey);
      setLinked(id);
      setStorageError("");
    } catch {
      setStorageError("Could not save the link. Check your browser storage and try again.");
    }
  }

  return (
    <fieldset lang="en" className="grid min-w-0 gap-2 border-t border-border pt-3 text-sm">
      <legend className="pr-2 font-medium">Local check</legend>
      {linked && (
        <Link
          to="/runs"
          search={{ run: linked }}
          target="_blank"
          rel="noopener noreferrer"
          className={runLinkStyle}
        >
          View result and logs <span className="font-mono text-xs">{linked.slice(0, 8)}</span>
          <ArrowUpRightIcon aria-hidden="true" className="size-4" />
          <span className="sr-only">(opens in a new tab)</span>
        </Link>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={picking}
          onClick={() => setPicking((open) => !open)}
        >
          {picking ? "Close check picker" : linked ? "Change linked check" : "Link a check"}
        </Button>
        {linked && (
          <Button type="button" size="sm" variant="ghost" onClick={() => save()}>
            Unlink check
          </Button>
        )}
      </div>
      {picking && <RunPicker linked={linked} onLink={save} />}
      {(picking || linked) && (
        <p className="text-xs text-muted-foreground">
          Choosing a check saves its link immediately in this browser.
        </p>
      )}
      {storageError && (
        <p role="alert" className="text-destructive">
          {storageError}
        </p>
      )}
    </fieldset>
  );
}
