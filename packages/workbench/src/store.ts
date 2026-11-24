import { readTasks, type Task } from "./tasks";

type BoardStorage = Pick<Storage, "getItem" | "setItem">;
type Snapshot = { status: "ready"; tasks: Task[] } | { status: "invalid" | "unavailable" };

// Accessing window.localStorage itself can throw when browser storage is blocked.
export function createBoardStore(scope: string, storage: () => BoardStorage = () => localStorage) {
  const key = `kipivo.workbench.v1:${scope}`;
  const raw = () => storage().getItem(key);
  return {
    key,
    raw,
    download() {
      const url = URL.createObjectURL(new Blob([raw() ?? "[]"], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "kipivo-board-backup.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    },
    load(): Snapshot {
      let value: string | null;
      try {
        value = raw();
      } catch {
        return { status: "unavailable" };
      }
      try {
        return { status: "ready", tasks: readTasks(value) };
      } catch {
        return { status: "invalid" };
      }
    },
    change(update: (current: Task[]) => Task[]) {
      const next = update(readTasks(raw()));
      storage().setItem(key, JSON.stringify(next));
      return next;
    },
    reset() {
      const value = raw();
      if (value === null) return;
      try {
        // Another tab may have repaired the board since the confirmation opened.
        readTasks(value);
      } catch {
        const target = storage();
        target.setItem(`${key}:backup:${crypto.randomUUID()}`, value);
        target.setItem(key, "[]");
      }
    },
  };
}
