import { boardTasks } from "@kipivo/account/board";
import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { BoardView } from "@kipivo/workbench";
import { RestoreBoardButton } from "@kipivo/workbench/restore";
import { createBrowserBoard, downloadBackup } from "@kipivo/workbench/browser";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { accountClient } from "@/features/account/client";
import { BoardLoading } from "./board-loading";
import { BoardHeader } from "./board-header";
import { useRemoteBoard, type BoardSnapshot } from "@/features/workbench/use-remote-board";
import { useBoardShortcuts } from "@/features/workbench/use-shortcuts";
import { localCheckDetails } from "./local-check";

const messages = {
  load: "Unable to load your personal board.",
  save: "Unable to save your board. Try again.",
  conflict: "Your board changed in another browser. Review the latest tasks before saving again.",
  unavailable: "Unable to load your personal board.",
  download: "Unable to download the local board.",
};

type LegacyBoard = ReturnType<ReturnType<typeof createBrowserBoard>["load"]>;

export function PersonalBoard({ id, scope }: { id: string; scope: ReactNode }) {
  const matchesShortcut = useBoardShortcuts();
  const store = useMemo(() => createBrowserBoard(`account:${id}`), [id]);
  const importKey = `${store.key}:imported`;
  const [legacy, setLegacy] = useState<LegacyBoard>();
  const [imported, setImported] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const api = await accountClient();
      return api.accounts.board.get({ id }, { signal });
    },
    [id],
  );
  const save = async (snapshot: BoardSnapshot, signal: AbortSignal) =>
    (await accountClient()).accounts.board.update({ id, ...snapshot }, { signal });
  const watch = useCallback(
    async (revision: number, signal: AbortSignal) =>
      (await accountClient()).accounts.board.watch({ id, revision }, { signal }),
    [id],
  );
  const model = useRemoteBoard({ load, save, watch, messages });

  useEffect(() => {
    try {
      if (!localStorage.getItem(importKey)) setLegacy(store.load());
    } catch {
      // The account board also works when the browser blocks local storage.
    }
  }, [importKey, store]);

  async function importTasks(tasks: BoardSnapshot["tasks"]) {
    const incoming = boardTasks.parse(tasks);
    const saved = await model.change((current) => {
      const merged = new Map(current.map((task) => [task.id, task]));
      for (const task of incoming) {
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
    setDownloadFailed(false);
  }

  const localTasks = legacy?.status === "ready" ? legacy.tasks : [];
  const offerBackup = localTasks.length > 0 || legacy?.status === "invalid";
  return (
    <BoardView
      key={model.accessVersion}
      matchesShortcut={matchesShortcut}
      renderTaskDetails={localCheckDetails(["account", id])}
      description={m.workbenchAccountStorage()}
      model={model}
      loading={<BoardLoading />}
      renderHeader={(props) => <BoardHeader {...props} scope={scope} />}
      notice={
        offerBackup ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 px-4 py-3">
            <p className="text-sm">
              {legacy?.status === "invalid"
                ? m.workbenchImportInvalid()
                : m.workbenchImportNotice()}
            </p>
            {downloadFailed && (
              <p role="alert" className="text-sm text-destructive">
                {messages.download}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {legacy?.status === "invalid" && (
                <RestoreBoardButton
                  locale="en"
                  restore={(value) => {
                    const result = store.restore(value);
                    if (result === "restored") {
                      setLegacy(store.load());
                      setDownloadFailed(false);
                    }
                    return result;
                  }}
                />
              )}
              {localTasks.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={model.saving}
                  onClick={() => void importTasks(localTasks)}
                >
                  {m.workbenchImportAccount()}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  try {
                    downloadBackup(store.raw());
                    setDownloadFailed(false);
                  } catch {
                    setDownloadFailed(true);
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
