import type { ApiClient } from "@kipivo/contract";
import type { BoardModel } from "@kipivo/workbench";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorStatus } from "@/features/account/client";
import { useAccountSession } from "@/features/account/session";

export type BoardSnapshot = Awaited<ReturnType<ApiClient["accounts"]["board"]["get"]>>;
type WatchResult = Awaited<ReturnType<ApiClient["accounts"]["board"]["watch"]>>;
type Issue = "load" | "save" | "conflict" | "unavailable";

const pollInterval = 15_000;
const minimumWatchDelay = 250;

export function useRemoteBoard({
  load,
  save,
  watch,
  messages,
}: {
  load(signal?: AbortSignal): Promise<BoardSnapshot>;
  save(snapshot: BoardSnapshot, signal: AbortSignal): Promise<BoardSnapshot>;
  watch(revision: number, signal: AbortSignal): Promise<WatchResult>;
  messages: Record<Issue, string>;
}): BoardModel & { accessVersion: number } {
  const { refresh } = useAccountSession();
  const [snapshot, setSnapshot] = useState<BoardSnapshot>();
  const [issue, setIssue] = useState<Issue>();
  const [saving, setSaving] = useState(false);
  const [accessVersion, setAccessVersion] = useState(0);
  const latest = useRef<BoardSnapshot>(undefined);
  const highestRevision = useRef(-1);
  const writing = useRef<AbortController>(undefined);
  const sync = useRef<{ stop(): void; start(revalidate: boolean): boolean }>(undefined);

  const acceptSnapshot = useCallback((board: BoardSnapshot, signal: AbortSignal) => {
    if (signal.aborted || board.revision < highestRevision.current) return;
    if (latest.current?.revision !== board.revision) {
      highestRevision.current = board.revision;
      latest.current = board;
      setSnapshot(board);
    }
    setIssue((current) => (current === "load" || current === "unavailable" ? undefined : current));
  }, []);

  const clearBoard = useCallback(() => {
    if (latest.current) setAccessVersion((current) => current + 1);
    latest.current = undefined;
    setSnapshot(undefined);
    setIssue("unavailable");
  }, []);

  const reportAccessLoss = useCallback(
    (cause: unknown) => {
      const status = errorStatus(cause);
      if (status !== 401 && status !== 403 && status !== 404) return false;
      clearBoard();
      if (status === 401 || status === 403) void refresh();
      return true;
    },
    [clearBoard, refresh],
  );

  useEffect(() => {
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let watchUnsupported = false;

    async function readBoard(signal: AbortSignal) {
      acceptSnapshot(await load(signal), signal);
    }

    async function watchBoard(revision: number, signal: AbortSignal) {
      let result: WatchResult;
      try {
        result = await watch(revision, signal);
      } catch (cause) {
        if (signal.aborted) return pollInterval;
        const status = errorStatus(cause);
        if (status !== 404 && status !== 405 && status !== 501) throw cause;
        // A defined 404 belongs to the board. A missing watch route on an older service needs a GET.
        if (status === 404 && cause instanceof Error && "defined" in cause && cause.defined) {
          throw cause;
        }
        await readBoard(signal);
        if (!signal.aborted) watchUnsupported = true;
        return pollInterval;
      }
      if (!signal.aborted && result.changed) await readBoard(signal);
      const nextDelay =
        result.changed && latest.current?.revision === revision ? pollInterval : minimumWatchDelay;
      return Number.isFinite(result.retryAfterMs)
        ? Math.max(nextDelay, result.retryAfterMs)
        : pollInterval;
    }

    async function poll(signal: AbortSignal, revalidate: boolean) {
      let delay = pollInterval;
      try {
        const board = latest.current;
        if (board && !revalidate && !watchUnsupported) {
          delay = await watchBoard(board.revision, signal);
        } else {
          await readBoard(signal);
          if (!watchUnsupported && latest.current) delay = 0;
        }
      } catch (cause) {
        if (signal.aborted || reportAccessLoss(cause)) return;
        if (!latest.current) {
          setIssue("load");
          return;
        }
      }
      if (!signal.aborted) timer = setTimeout(() => void poll(signal, false), delay);
    }

    function stop() {
      controller?.abort();
      clearTimeout(timer);
    }

    function showOffline() {
      stop();
      if (!latest.current) setIssue((current) => current ?? "load");
    }

    function start(revalidate: boolean) {
      if (!navigator.onLine) {
        showOffline();
        return false;
      }
      stop();
      if (writing.current || document.visibilityState === "hidden") return false;
      controller = new AbortController();
      void poll(controller.signal, revalidate);
      return true;
    }

    const revalidate = () => start(true);
    sync.current = { stop, start };
    document.addEventListener("visibilitychange", revalidate);
    window.addEventListener("online", revalidate);
    window.addEventListener("offline", showOffline);
    revalidate();
    return () => {
      stop();
      writing.current?.abort();
      writing.current = undefined;
      sync.current = undefined;
      document.removeEventListener("visibilitychange", revalidate);
      window.removeEventListener("online", revalidate);
      window.removeEventListener("offline", showOffline);
    };
  }, [acceptSnapshot, load, reportAccessLoss, watch]);

  const change: BoardModel["change"] = async (update) => {
    const board = latest.current;
    if (!board || writing.current) return false;
    const controller = new AbortController();
    const { signal } = controller;
    writing.current = controller;
    sync.current?.stop();
    setSaving(true);
    setIssue(undefined);
    try {
      const tasks = update(board.tasks);
      if (!tasks) return false;
      acceptSnapshot(await save({ revision: board.revision, tasks }, signal), signal);
      return !signal.aborted;
    } catch (cause) {
      if (signal.aborted) return false;
      if (errorStatus(cause) === 409) {
        try {
          acceptSnapshot(await load(signal), signal);
          if (!signal.aborted) setIssue("conflict");
        } catch (readError) {
          if (!signal.aborted && !reportAccessLoss(readError)) setIssue("save");
        }
      } else if (!reportAccessLoss(cause)) {
        setIssue("save");
      }
      return false;
    } finally {
      if (!signal.aborted) {
        writing.current = undefined;
        setSaving(false);
        if (latest.current) sync.current?.start(false);
      }
    }
  };

  return {
    accessVersion,
    tasks: snapshot?.tasks ?? [],
    ready: Boolean(snapshot),
    saving,
    warning: issue ? messages[issue] : "",
    taskError: issue === "save" || issue === "conflict" ? messages[issue] : undefined,
    invalid: false,
    change,
    retry: () => {
      if (sync.current?.start(true)) setIssue(undefined);
    },
  };
}
