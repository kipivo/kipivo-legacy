import { expect, it, vi } from "vitest";
import { createBoardStore } from "./store";
import type { Task } from "./tasks";

it("leaves saved tasks untouched when an update is declined", () => {
  const tasks: Task[] = [{ id: "1", title: "Saved task", note: "", stage: "todo" }];
  const storage = { getItem: () => JSON.stringify(tasks), setItem: vi.fn() };
  const board = createBoardStore("guest", () => storage);
  expect(board.change(() => undefined)).toBeUndefined();
  expect(storage.setItem).not.toHaveBeenCalled();
  expect(board.change((current) => current)).toEqual(tasks);
  expect(storage.setItem).toHaveBeenCalledWith(board.key, JSON.stringify(tasks));
});

it("keeps a board repaired in another tab while reset confirmation was open", () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  const board = createBoardStore("guest", () => storage);
  values.set(board.key, "{broken");
  expect(board.load().status).toBe("invalid");
  const tasks = [{ id: "1", title: "Recovered task", note: "", stage: "todo" }];
  values.set(board.key, JSON.stringify(tasks));
  board.reset();
  expect(board.load()).toEqual({ status: "ready", tasks });
  expect([...values.keys()]).toEqual([board.key]);
});
