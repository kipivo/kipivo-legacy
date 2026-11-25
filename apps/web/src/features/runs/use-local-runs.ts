import { createConnectionSupervisor } from "@kipivo/client-runtime";
import { RunnerChanged, RunnerRequestError } from "@kipivo/runtime/client";
import type { RunDetail, RunnerStreamEvent, RunSummary } from "@kipivo/runtime/runs";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { localRuns } from "./client";

type LogEvent = Extract<RunnerStreamEvent, { type: "run.log" }>;
type Connection = "connecting" | "connected" | "offline" | "error";
type Selection = { requestedId?: string; detail?: RunDetail; error?: string };

function message(error: unknown) {
  return error instanceof Error ? error.message : "Could not reach the local runner.";
}

function isActive(run: RunSummary) {
  return run.status === "queued" || run.status === "running";
}

export function useLocalRuns(selectedRunId: string | undefined, selectRun: (id: string) => void) {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selection, setSelection] = useState<Selection>();
  const [connection, setConnection] = useState<Connection>("connecting");
  const [connectionError, setConnectionError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submission = useRef<AbortController | null>(null);
  const runnerInstance = useRef<string | undefined>(undefined);
  const refresh = useRef<(id?: string) => void>(() => {});
  const currentId = useEffectEvent(() => selectedRunId);

  useEffect(() => () => submission.current?.abort(), []);
  useEffect(() => {
    async function connect(attemptSignal: AbortSignal, connected: () => void) {
      const stream = new AbortController();
      const signal = AbortSignal.any([attemptSignal, stream.signal]);
      let failure: unknown;
      let history: RunSummary[] = [];
      let detailRequest: AbortController | undefined;
      let pending: LogEvent[] = [];
      let snapshot: { detail: RunDetail; seq: number } | undefined;
      let target: string | undefined;
      let watching: string | undefined;
      let requestedId: string | undefined;
      let selectionError: string | undefined;
      const cache = new Map<string, { detail: RunDetail; seq: number }>();

      function show() {
        setSelection({ requestedId, detail: snapshot?.detail, error: selectionError });
      }

      function applyLog(event: LogEvent) {
        if (!snapshot || event.seq <= snapshot.seq) return true;
        if (event.seq !== snapshot.seq + 1) return false;
        snapshot.seq = event.seq;
        snapshot.detail = {
          ...snapshot.detail,
          logs: snapshot.detail.logs + event.chunk,
          logTruncated: event.truncated,
        };
        return true;
      }

      function remember() {
        if (!snapshot || isActive(snapshot.detail)) return;
        if (cache.size >= 20 && !cache.has(snapshot.detail.id)) {
          const first = cache.keys().next();
          if (!first.done) cache.delete(first.value);
        }
        cache.set(snapshot.detail.id, snapshot);
      }

      async function load(id: string, request: AbortController, useCache: boolean) {
        watching = id;
        pending = [];
        const cached = useCache ? cache.get(id) : undefined;
        if (cached) return cached;
        try {
          const result = await localRuns.getRunSnapshot(id, {
            signal: request.signal,
            expectedInstance: runnerInstance.current,
          });
          if (result.seq === undefined)
            throw new Error("The local runner did not provide a log sequence.");
          return { detail: result.detail, seq: result.seq };
        } catch (error) {
          if (error instanceof RunnerRequestError && error.status === 404) return undefined;
          throw error;
        }
      }

      async function select(id?: string, force = false) {
        if (signal.aborted) return;
        const next = id ?? history[0]?.id;
        if (!force && next === target && id === requestedId && !selectionError) return;
        target = next;
        requestedId = id;
        detailRequest?.abort();
        const request = (detailRequest = new AbortController());
        const replaced = snapshot?.detail.id !== next;
        if (replaced) snapshot = undefined;
        watching = undefined;
        selectionError = undefined;
        if (!next || replaced) show();
        if (!next) return;
        try {
          let result = await load(next, request, !force);
          if (request.signal.aborted || signal.aborted) return;
          if (!result) {
            selectionError = "The requested run could not be found.";
            const latest = history.find((run) => run.id !== next);
            if (latest) result = await load(latest.id, request, true);
            if (request.signal.aborted || signal.aborted) return;
            if (result) selectionError += " Showing the latest available run instead.";
          }
          snapshot = result;
          if (snapshot) {
            for (const event of pending) {
              if (!applyLog(event)) {
                void select(id, true);
                return;
              }
            }
            const summary = history.find((run) => run.id === snapshot?.detail.id);
            if (summary) mergeSummary(summary);
            remember();
          }
          show();
        } catch (error) {
          if (request.signal.aborted || signal.aborted) return;
          if (error instanceof RunnerChanged) {
            failure = error;
            stream.abort();
          } else {
            selectionError = "Could not load the run output. Select the run again to retry.";
            show();
          }
        } finally {
          if (detailRequest === request) {
            detailRequest = undefined;
            pending = [];
          }
        }
      }

      function mergeSummary(run: RunSummary) {
        if (!snapshot || snapshot.detail.id !== run.id) return;
        const { detail } = snapshot;
        if (
          (!isActive(detail) && isActive(run)) ||
          (detail.status === "running" && run.status === "queued")
        )
          return;
        snapshot.detail = {
          ...run,
          logs: detail.logs,
          logTruncated: detail.logTruncated || run.logTruncated,
        };
      }

      try {
        await localRuns.subscribeEvents({
          signal,
          onOpen(instance) {
            if (runnerInstance.current !== instance) setSelection(undefined);
            runnerInstance.current = instance;
          },
          onEvent(event) {
            if (signal.aborted) return;
            if (event.type === "snapshot") {
              refresh.current = (id) => void select(id);
              history = event.runs;
              setRuns(history);
              connected();
              void select(currentId(), true);
            } else if (event.type === "run.updated") {
              const position = history.findIndex(({ id }) => id === event.run.id);
              history =
                position === -1
                  ? [event.run, ...history].slice(0, 20)
                  : history.map((run, index) => (index === position ? event.run : run));
              setRuns(history);
              if (snapshot?.detail.id === event.run.id) {
                mergeSummary(event.run);
                remember();
                show();
              }
              void select(currentId());
            } else if (watching === event.id) {
              if (detailRequest) {
                pending.push(event);
              } else if (!applyLog(event)) {
                void select(currentId(), true);
              } else {
                show();
              }
            }
          },
        });
      } catch (error) {
        failure ??= error;
      } finally {
        detailRequest?.abort();
        if (!attemptSignal.aborted) refresh.current = () => {};
      }
      if (attemptSignal.aborted) return;
      if (failure instanceof RunnerChanged) {
        runnerInstance.current = undefined;
        setRuns([]);
        setSelection(undefined);
        return { status: "offline", retryImmediately: true } as const;
      }
      const offline = !failure || (failure instanceof RunnerRequestError && failure.status === 503);
      return { status: offline ? ("offline" as const) : ("error" as const), error: failure };
    }

    const supervisor = createConnectionSupervisor({
      mode: "retry",
      run: ({ signal, connected }) => connect(signal, connected),
      onState(state) {
        if (state.status === "idle") return;
        setConnection(state.status);
        setConnectionError(
          "error" in state
            ? state.error
              ? message(state.error)
              : "The local runner disconnected."
            : "",
        );
      },
    });
    const wake = () => supervisor.wake();
    const onVisibility = () => {
      if (document.visibilityState === "visible") wake();
    };
    supervisor.start();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      refresh.current = () => {};
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", onVisibility);
      supervisor.stop();
    };
  }, []);

  useEffect(() => refresh.current(selectedRunId), [selectedRunId]);

  async function submit() {
    if (submission.current) return;
    const abort = new AbortController();
    const instanceAtStart = runnerInstance.current;
    submission.current = abort;
    setSubmitting(true);
    setSubmitError("");
    try {
      const { id, instance } = await localRuns.submitCheck(abort.signal);
      if (
        !abort.signal.aborted &&
        (runnerInstance.current === instanceAtStart || runnerInstance.current === instance)
      ) {
        selectRun(id);
      }
    } catch (error) {
      if (!abort.signal.aborted) setSubmitError(message(error));
    } finally {
      submission.current = null;
      if (!abort.signal.aborted) setSubmitting(false);
    }
  }

  const currentSelection = selection?.requestedId === selectedRunId ? selection : undefined;
  return {
    runs,
    detail: currentSelection?.detail,
    detailError: currentSelection?.error ?? "",
    selectRun(id: string) {
      if (id === selectedRunId) refresh.current(id);
      else selectRun(id);
    },
    connection,
    connectionError,
    submitError,
    submitting,
    canSubmit: connection === "connected" && !submitting && !runs.some(isActive),
    submit,
  };
}
