import {
  runDetail,
  runList,
  runnerError,
  runnerInstanceHeader,
  submittedRun,
  type RunDetail,
  type RunSummary,
} from "@kipivo/runtime/runs";
import { useEffect, useRef, useState } from "react";

const url = "/api/local/runs";
const maxCachedRuns = 20;

class RunnerRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

class RunnerChanged extends Error {}

interface Selection {
  requestedId?: string;
  detail?: RunDetail;
  error: string;
}

interface CachedDetail {
  detail: RunDetail;
  listed: boolean;
}

// A null entry records a 404 for an ID outside the current runner's list.
type RunCache = Map<string, CachedDetail | null>;

function cacheRun(cache: RunCache, id: string, entry: CachedDetail | null) {
  cache.delete(id);
  cache.set(id, entry);
  if (cache.size > maxCachedRuns) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
}

async function readRunResponse(path: string, init: RequestInit, expectedInstance?: string | null) {
  const response = await fetch(path, init);
  const instance = response.headers.get(runnerInstanceHeader);
  // A 404 only means the record is missing if the list and detail came from the same runner.
  if (
    expectedInstance !== undefined &&
    (response.ok || response.status === 404) &&
    instance !== expectedInstance
  ) {
    throw new RunnerChanged();
  }
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    const result = runnerError.safeParse(data);
    throw new RunnerRequestError(
      response.status,
      result.success ? result.data.error : "Could not reach the local runner.",
    );
  }
  return { data: (await response.json()) as unknown, instance };
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "Could not reach the local runner.";
}

function isActive(run: RunSummary) {
  return run.status === "queued" || run.status === "running";
}

function matchesSummary(detail: RunDetail, summary: RunSummary) {
  return (
    detail.status === summary.status &&
    detail.createdAt === summary.createdAt &&
    detail.startedAt === summary.startedAt &&
    detail.finishedAt === summary.finishedAt &&
    detail.exitCode === summary.exitCode &&
    detail.error === summary.error &&
    detail.logTruncated === summary.logTruncated
  );
}

export function useLocalRuns(selectedRunId: string | undefined, selectRun: (id: string) => void) {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selection, setSelection] = useState<Selection>();
  const [connection, setConnection] = useState<"connecting" | "connected" | "offline" | "error">(
    "connecting",
  );
  const [connectionError, setConnectionError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submission = useRef<AbortController | null>(null);
  const runnerInstance = useRef<string | null | undefined>(undefined);
  const cachedRuns = useRef<RunCache | null>(null);

  useEffect(() => () => submission.current?.abort(), []);

  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    const cache = (cachedRuns.current ??= new Map());
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function loadDetail(id: string, next: RunSummary[], instance: string | null) {
      const cached = instance ? cache.get(id) : undefined;
      const summary = next.find((run) => run.id === id);
      if (cached === null && !summary) {
        cacheRun(cache, id, null);
        return undefined;
      }
      // Recheck a completed run once when it leaves the 20-record list.
      if (cached && (summary ? matchesSummary(cached.detail, summary) : !cached.listed)) {
        cacheRun(cache, id, { detail: cached.detail, listed: Boolean(summary) });
        return cached.detail;
      }
      try {
        const { data } = await readRunResponse(`${url}/${id}`, { signal }, instance);
        const detail = runDetail.parse(data);
        if (detail.id !== id) throw new Error("The local runner returned a different run.");
        if (!signal.aborted && instance) {
          if (isActive(detail)) cache.delete(id);
          else cacheRun(cache, id, { detail, listed: Boolean(summary) });
        }
        return detail;
      } catch (error) {
        if (!(error instanceof RunnerRequestError) || error.status !== 404) throw error;
        if (!signal.aborted && instance) {
          if (summary) cache.delete(id);
          else cacheRun(cache, id, null);
        }
        return undefined;
      }
    }

    async function refreshSelection(next: RunSummary[], instance: string | null) {
      const id = selectedRunId ?? next[0]?.id;
      let detail: RunDetail | undefined;
      let errorMessage = "";
      try {
        if (id) {
          detail = await loadDetail(id, next, instance);
          if (signal.aborted) return;
          if (!detail) {
            errorMessage = "The requested run could not be found.";
            const latest = next.find((run) => run.id !== id);
            if (latest) detail = await loadDetail(latest.id, next, instance);
            if (detail) errorMessage += " Showing the latest available run instead.";
          }
        }
      } catch (error) {
        if (error instanceof RunnerChanged) throw error;
        if (!signal.aborted) cache.clear();
        errorMessage = [errorMessage, "Could not load the run output. Retrying automatically."]
          .filter(Boolean)
          .join(" ");
      }
      if (signal.aborted) return;
      setSelection({ requestedId: selectedRunId, detail, error: errorMessage });
    }

    async function poll() {
      try {
        const { data, instance } = await readRunResponse(url, { signal });
        const next = runList.parse(data);
        if (signal.aborted) return;
        if (runnerInstance.current !== instance) {
          cache.clear();
          setSelection(undefined);
        }
        runnerInstance.current = instance;
        for (const run of next) {
          if (cache.get(run.id) === null) cache.delete(run.id);
        }
        setRuns(next);
        setConnection("connected");
        setConnectionError("");
        await refreshSelection(next, instance);
      } catch (error) {
        if (signal.aborted) return;
        cache.clear();
        if (error instanceof RunnerChanged) {
          runnerInstance.current = undefined;
          setRuns([]);
          setSelection(undefined);
          setConnection("connecting");
          setConnectionError("");
          return;
        }
        setConnection(
          error instanceof RunnerRequestError && error.status === 503 ? "offline" : "error",
        );
        setConnectionError(message(error));
      } finally {
        if (!signal.aborted) timer = setTimeout(() => void poll(), 1000);
      }
    }
    void poll();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [selectedRunId]);

  async function submit() {
    if (submission.current) return;
    const abort = new AbortController();
    const instanceAtStart = runnerInstance.current;
    submission.current = abort;
    setSubmitting(true);
    setSubmitError("");
    try {
      const { data, instance } = await readRunResponse(url, {
        method: "POST",
        signal: abort.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "check" }),
      });
      const result = submittedRun.parse(data);
      if (
        !abort.signal.aborted &&
        (runnerInstance.current === instanceAtStart || runnerInstance.current === instance)
      ) {
        selectRun(result.id);
      }
    } catch (error) {
      if (!abort.signal.aborted) setSubmitError(message(error));
    } finally {
      submission.current = null;
      if (!abort.signal.aborted) setSubmitting(false);
    }
  }

  const active = runs.some(isActive);
  const canSubmit = connection === "connected" && !submitting && !active;
  const currentSelection = selection?.requestedId === selectedRunId ? selection : undefined;
  return {
    runs,
    detail: currentSelection?.detail,
    detailError: currentSelection?.error ?? "",
    selectRun,
    connection,
    connectionError,
    submitError,
    submitting,
    canSubmit,
    submit,
  };
}
