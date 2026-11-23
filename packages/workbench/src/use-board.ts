import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Task } from "./tasks";
import { createBoardStore } from "./store";

const storageErrors = {
  download: m.workbenchDownloadError,
  reset: m.workbenchResetError,
  change: m.workbenchChangeError,
};

// The parent remounts this hook on identity changes, so one account never sees another board.
export function useBoard(scope: string, locale: Locale) {
  const store = useMemo(() => createBoardStore(scope), [scope]);
  const [board, setBoard] = useState<ReturnType<typeof store.load> | null>(null);
  const [error, setError] = useState<keyof typeof storageErrors>();
  const load = useCallback(() => {
    setBoard(store.load());
    setError(undefined);
  }, [store]);
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === null || event.key === store.key) load();
    }
    load();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [store, load]);

  function download() {
    try {
      const value = store.raw() ?? "[]";
      const url = URL.createObjectURL(new Blob([value], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "kipivo-board-backup.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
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
  function change(update: (current: Task[]) => Task[]) {
    try {
      setBoard({ status: "ready", tasks: store.change(update) });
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
  };
}
