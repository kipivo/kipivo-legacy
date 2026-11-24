import type { ApiClient } from "@kipivo/contract";
import { Button } from "@kipivo/ui/components/button";
import { BoardView, type BoardModel } from "@kipivo/workbench";
import { createBoardStore } from "@kipivo/workbench/store";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { accountClient, errorStatus } from "@/features/account/client";
import { useAccountSession } from "@/features/account/session";

const messages = {
  load: "Unable to load your personal board.",
  save: "Unable to save your board. Try again.",
  conflict: "Your board changed in another browser. Review the latest tasks before saving again.",
  download: "Unable to download the local board.",
};

type LegacyBoard = ReturnType<ReturnType<typeof createBoardStore>["load"]>;
type Snapshot = Awaited<ReturnType<ApiClient["accounts"]["board"]["get"]>>;

export function PersonalBoard({ id }: { id: string }) {
  const { refresh } = useAccountSession();
  const store = useMemo(() => createBoardStore(`account:${id}`), [id]);
  const importKey = `${store.key}:imported`;
  const [legacy, setLegacy] = useState<LegacyBoard>();
  const [imported, setImported] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [issue, setIssue] = useState<keyof typeof messages>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);

  const refreshSession = useCallback(
    (cause: unknown) => {
      const status = errorStatus(cause);
      if (status === 401 || status === 403) void refresh();
    },
    [refresh],
  );

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const api = await accountClient();
      return api.accounts.board.get({ id }, { signal });
    },
    [id],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then(
      (board) => {
        if (!controller.signal.aborted) setSnapshot(board);
      },
      (cause: unknown) => {
        if (controller.signal.aborted) return;
        refreshSession(cause);
        setIssue("load");
      },
    );
    return () => controller.abort();
  }, [attempt, load, refreshSession]);

  useEffect(() => {
    try {
      if (!localStorage.getItem(importKey)) setLegacy(store.load());
    } catch {
      // The account board also works when the browser blocks local storage.
    }
  }, [importKey, store]);

  const change: BoardModel["change"] = async (update) => {
    if (!snapshot || writing.current) return false;
    writing.current = true;
    setSaving(true);
    setIssue(undefined);
    try {
      const api = await accountClient();
      const board = await api.accounts.board.update({
        id,
        revision: snapshot.revision,
        tasks: update(snapshot.tasks),
      });
      setSnapshot(board);
      return true;
    } catch (cause) {
      refreshSession(cause);
      if (errorStatus(cause) === 409) {
        try {
          setSnapshot(await load());
          setIssue("conflict");
        } catch (readError) {
          refreshSession(readError);
          setIssue("save");
        }
      } else {
        setIssue("save");
      }
      return false;
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  async function importTasks(tasks: Snapshot["tasks"]) {
    const saved = await change((current) => {
      const merged = new Map(current.map((task) => [task.id, task]));
      for (const task of tasks) {
        if (!merged.has(task.id)) merged.set(task.id, task);
      }
      return [...merged.values()];
    });
    if (!saved) return;
    try {
      localStorage.setItem(importKey, "true");
    } catch {}
    setLegacy(undefined);
    setImported(true);
  }

  const localTasks = legacy?.status === "ready" ? legacy.tasks : [];
  const offerBackup = localTasks.length > 0 || legacy?.status === "invalid";
  return (
    <BoardView
      description="Your tasks are saved to your account and available in other browsers."
      model={{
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
      }}
      notice={
        offerBackup ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 px-4 py-3">
            <p className="text-sm">
              {legacy?.status === "invalid"
                ? "The board saved in this browser could not be opened."
                : "You have tasks saved in this browser."}
            </p>
            <div className="flex flex-wrap gap-2">
              {localTasks.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => void importTasks(localTasks)}
                >
                  Import local tasks
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  try {
                    store.download();
                  } catch {
                    setIssue("download");
                  }
                }}
              >
                Download local backup
              </Button>
            </div>
          </div>
        ) : imported ? (
          <p role="status" className="mb-4 text-sm">
            Local tasks imported.
          </p>
        ) : undefined
      }
    />
  );
}
