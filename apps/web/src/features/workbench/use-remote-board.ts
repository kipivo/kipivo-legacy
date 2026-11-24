import type { ApiClient } from "@kipivo/contract";
import type { BoardModel } from "@kipivo/workbench";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorStatus } from "@/features/account/client";
import { useAccountSession } from "@/features/account/session";

export type BoardSnapshot = Awaited<ReturnType<ApiClient["accounts"]["board"]["get"]>>;
type Issue = "load" | "save" | "conflict" | "unavailable";

export function useRemoteBoard({
  load,
  save,
  messages,
  clearOnAccessLoss = false,
}: {
  load(signal?: AbortSignal): Promise<BoardSnapshot>;
  save(snapshot: BoardSnapshot): Promise<BoardSnapshot>;
  messages: Record<Issue, string>;
  clearOnAccessLoss?: boolean;
}): BoardModel {
  const { refresh } = useAccountSession();
  const [snapshot, setSnapshot] = useState<BoardSnapshot>();
  const [issue, setIssue] = useState<Issue>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);

  const reportFailure = useCallback(
    (cause: unknown, fallback: "load" | "save") => {
      const status = errorStatus(cause);
      if (status === 401 || status === 403) void refresh();
      if (clearOnAccessLoss && (status === 401 || status === 403 || status === 404)) {
        setSnapshot(undefined);
        setIssue("unavailable");
      } else {
        setIssue(fallback);
      }
    },
    [clearOnAccessLoss, refresh],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then(
      (board) => {
        if (!controller.signal.aborted) setSnapshot(board);
      },
      (cause: unknown) => {
        if (!controller.signal.aborted) reportFailure(cause, "load");
      },
    );
    return () => controller.abort();
  }, [attempt, load, reportFailure]);

  const change: BoardModel["change"] = async (update) => {
    if (!snapshot || writing.current) return false;
    writing.current = true;
    setSaving(true);
    setIssue(undefined);
    try {
      const tasks = update(snapshot.tasks);
      if (!tasks) return false;
      setSnapshot(await save({ revision: snapshot.revision, tasks }));
      return true;
    } catch (cause) {
      if (errorStatus(cause) === 409) {
        try {
          setSnapshot(await load());
          setIssue("conflict");
        } catch (readError) {
          reportFailure(readError, "save");
        }
      } else {
        reportFailure(cause, "save");
      }
      return false;
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  return {
    tasks: snapshot?.tasks ?? [],
    ready: Boolean(snapshot),
    saving,
    warning: issue ? messages[issue] : "",
    taskError: issue === "save" || issue === "conflict" ? messages[issue] : undefined,
    invalid: false,
    change,
    retry: () => {
      setIssue(undefined);
      setAttempt((current) => current + 1);
    },
  };
}
