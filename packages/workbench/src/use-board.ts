import { useCallback, useEffect, useMemo, useState } from "react";
import type { Task } from "./tasks";
import { createBoardStore } from "./store";

// The parent remounts this hook on identity changes, so one account never sees another board.
export function useBoard(scope: string) {
  const store = useMemo(() => createBoardStore(scope), [scope]);
  const [board, setBoard] = useState<ReturnType<typeof store.load> | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setBoard(store.load());
    setError("");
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
      setError("Could not download saved data. Check your browser settings and try again.");
    }
  }

  function reset() {
    try {
      store.reset();
      load();
    } catch {
      setError("Could not start a new board. Check available browser storage and try again.");
    }
  }
  function change(update: (current: Task[]) => Task[]) {
    try {
      setBoard({ status: "ready", tasks: store.change(update) });
      setError("");
      return true;
    } catch {
      setError("Changes were not saved. Check available browser storage and try again.");
      return false;
    }
  }
  const invalid = board?.status === "invalid";
  const warning =
    error ||
    (invalid
      ? "Saved board data is invalid. Download a copy before starting a new board."
      : board?.status === "unavailable"
        ? "Cannot access browser storage. Check your browser settings and try again."
        : "");
  const ready = board?.status === "ready";
  return {
    tasks: ready ? board.tasks : [],
    ready,
    warning,
    invalid,
    change,
    retry: load,
    download,
    reset,
  };
}
