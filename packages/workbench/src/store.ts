import { storedBoardTasks } from "@kipivo/account/board";
import type { Task, UpdateTasks } from "./tasks";

type BoardStorage = Pick<Storage, "getItem" | "setItem">;
type Snapshot = { status: "ready"; tasks: Task[] } | { status: "invalid" | "unavailable" };
export type BoardRestoreResult = "restored" | "invalid" | "occupied";

function readTasks(value: string | null) {
  return value === null ? [] : storedBoardTasks.parse(JSON.parse(value));
}

// Accessing window.localStorage itself can throw when browser storage is blocked.
export function createBoardStore(scope: string, storage: () => BoardStorage = () => localStorage) {
  const key = `kipivo.workbench.v1:${scope}`;
  const raw = () => storage().getItem(key);

  function write(tasks: Task[], backup?: string) {
    const target = storage();
    if (backup !== undefined) target.setItem(`${key}:backup:${crypto.randomUUID()}`, backup);
    target.setItem(key, JSON.stringify(tasks));
  }

  function change(update: (current: Task[]) => Task[]): Task[];
  function change(update: UpdateTasks): Task[] | undefined;
  function change(update: UpdateTasks) {
    const current = readTasks(raw());
    const previous = new Map(current.map((task) => [task.id, task]));
    const tasks = update(current);
    if (!tasks) return;
    const validated = storedBoardTasks.parse(
      tasks.map((task) => ({ ...previous.get(task.id), ...task })),
    );
    write(validated);
    return validated;
  }

  return {
    key,
    raw,
    change,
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
    restore(value: string): BoardRestoreResult {
      let tasks: Task[];
      try {
        tasks = readTasks(value);
      } catch {
        return "invalid";
      }

      const current = raw();
      let backup: string | undefined;
      try {
        if (readTasks(current).length > 0) return "occupied";
      } catch {
        backup = current ?? undefined;
      }
      write(tasks, backup);
      return "restored";
    },
    reset() {
      const value = raw();
      if (value === null) return;
      try {
        // Another tab may have repaired the board since the confirmation opened.
        readTasks(value);
      } catch {
        write([], value);
      }
    },
  };
}
