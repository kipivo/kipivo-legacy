import { expect, it } from "vitest";
import { createBoardStore } from "./store";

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
