import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { UpdateTasks } from "./tasks";
import { createBrowserBoard, downloadBackup, subscribeToBoard } from "./browser";

const storageErrors = {
  download: m.workbenchDownloadError,
  reset: m.workbenchResetError,
  change: m.workbenchChangeError,
};

// The parent remounts this hook on identity changes, so one account never sees another board.
export function useBoard(scope: string, locale: Locale) {
  const store = useMemo(() => createBrowserBoard(scope), [scope]);
  const [board, setBoard] = useState<ReturnType<typeof store.load> | null>(null);
  const [error, setError] = useState<keyof typeof storageErrors>();
  const load = useCallback(() => {
    setBoard(store.load());
    setError(undefined);
  }, [store]);
  useEffect(() => {
    load();
    return subscribeToBoard(store.key, load);
  }, [store, load]);

  function download() {
    try {
      downloadBackup(store.raw());
    } catch {
      setError("download");
    }
  }

  function reset() {
    try {
      store.reset();
      load();
    } catch {
      setError("reset");
    }
  }
  function restore(value: string) {
    const result = store.restore(value);
    if (result === "restored") load();
    return result;
  }

  function change(update: UpdateTasks) {
    try {
      const tasks = store.change(update);
      if (!tasks) {
        load();
        return false;
      }
      setBoard({ status: "ready", tasks });
      setError(undefined);
      return true;
    } catch {
      setError("change");
      return false;
    }
  }
  const invalid = board?.status === "invalid";
  const warningMessage = error
    ? storageErrors[error]
    : invalid
      ? m.workbenchInvalidBoard
      : board?.status === "unavailable"
        ? m.workbenchStorageUnavailable
        : undefined;
  const ready = board?.status === "ready";
  return {
    tasks: ready ? board.tasks : [],
    ready,
    warning: warningMessage?.({}, { locale }) ?? "",
    invalid,
    change,
    retry: load,
    download,
    reset,
    restore,
  };
}
