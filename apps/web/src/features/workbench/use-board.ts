import { useCallback, useEffect, useState } from "react";
import { readTasks, type Task } from "./tasks";

// The parent remounts this hook on identity changes, so one account never sees another board.
export function useBoard(scope: string) {
  const key = `kipivo.workbench.v1:${scope}`;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [ready, setReady] = useState(false);
  const [warning, setWarning] = useState("");
  const [invalid, setInvalid] = useState(false);
  const load = useCallback(() => {
    let value: string | null;
    try {
      value = localStorage.getItem(key);
    } catch {
      setReady(false);
      setInvalid(false);
      setWarning("Cannot access browser storage. Check your browser settings and try again.");
      return;
    }
    try {
      setTasks(readTasks(value));
      setReady(true);
      setInvalid(false);
      setWarning("");
    } catch {
      setReady(false);
      setInvalid(true);
      setWarning("Saved board data is invalid. Download a copy before starting a new board.");
    }
  }, [key]);
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === null || event.key === key) load();
    }
    load();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key, load]);

  function download() {
    try {
      const value = localStorage.getItem(key) ?? "[]";
      const url = URL.createObjectURL(new Blob([value], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "kipivo-board-backup.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      setWarning("Could not download saved data. Check your browser settings and try again.");
    }
  }

  function reset() {
    try {
      const value = localStorage.getItem(key);
      try {
        // Another tab may have repaired the board since the confirmation opened.
        readTasks(value);
      } catch {
        if (value !== null) localStorage.setItem(`${key}:backup:${crypto.randomUUID()}`, value);
        localStorage.setItem(key, "[]");
      }
      load();
    } catch {
      setWarning("Could not start a new board. Check available browser storage and try again.");
    }
  }
  function change(update: (current: Task[]) => Task[]) {
    try {
      const next = update(readTasks(localStorage.getItem(key)));
      localStorage.setItem(key, JSON.stringify(next));
      setTasks(next);
      setWarning("");
      return true;
    } catch {
      setWarning("Changes were not saved. Check available browser storage and try again.");
      return false;
    }
  }
  return { tasks, ready, warning, invalid, change, retry: load, download, reset };
}
