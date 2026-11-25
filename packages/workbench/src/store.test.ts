import { personalBoard } from "@kipivo/account/board";
import { expect, it, vi } from "vitest";
import { createBoardStore } from "./store";

function openBoard(scope: string, storage: Parameters<typeof createBoardStore>[1]) {
  return createBoardStore(scope, storage, () => "test-backup");
}
import { getDraftIssue, type Task } from "./tasks";

const task = { id: "1", title: "Saved task", note: "", stage: "todo" } satisfies Task;

it("loads existing task data using the same normalization as the account API", () => {
  const tasks = [{ ...task, title: "  Saved task  ", note: " Keep note spacing " }];
  const board = openBoard("desktop", () => ({
    getItem: () => JSON.stringify(tasks),
    setItem: vi.fn(),
  }));
  expect(board.load()).toEqual({
    status: "ready",
    tasks: personalBoard.parse({ revision: 1, tasks }).tasks,
  });
});

it("keeps legacy metadata through task edits and keeps the account API shape", () => {
  const existing = { ...task, legacy: { labels: ["launch"] } };
  const sibling = { ...existing, id: "2", title: "Another task" };
  let raw = JSON.stringify([existing, sibling]);
  const board = openBoard("desktop", () => ({
    getItem: () => raw,
    setItem: (_key, value) => {
      raw = value;
    },
  }));
  const draft = { ...task, title: "  Edited task  " };
  const edited = { ...draft, title: "Edited task" };
  expect(board.load()).toEqual({ status: "ready", tasks: [existing, sibling] });
  const expected = [{ ...existing, ...edited }, sibling];
  expect(
    board.change((current) => current.map((item) => (item.id === draft.id ? draft : item))),
  ).toEqual(expected);
  expect(JSON.parse(raw)).toEqual(expected);
  expect(board.load()).toEqual({ status: "ready", tasks: expected });
  expect(personalBoard.parse({ revision: 1, tasks: expected }).tasks).toEqual([
    edited,
    { ...task, id: sibling.id, title: sibling.title },
  ]);
});

it.each([
  ["duplicate IDs", [task, { ...task, title: "Second task" }]],
  ["empty ID", [{ ...task, id: "" }]],
  ["blank title", [{ ...task, title: "  " }]],
  ["long title", [{ ...task, title: "x".repeat(141) }]],
  ["long notes", [{ ...task, note: "x".repeat(2001) }]],
  ["null bytes", [{ ...task, note: "\u0000" }]],
  ["unknown stage", [{ ...task, stage: "unknown" }]],
])("rejects %s in storage and on the account API", (_name, tasks) => {
  const setItem = vi.fn();
  const stored = JSON.stringify(tasks);
  const board = openBoard("desktop", () => ({ getItem: () => stored, setItem }));
  expect(personalBoard.safeParse({ revision: 1, tasks }).success).toBe(false);
  expect(board.load().status).toBe("invalid");
  expect(board.raw()).toBe(stored);
  expect(board.restore(stored)).toBe("invalid");
  expect(setItem).not.toHaveBeenCalled();
});

it("rejects replacing a populated board and validates local write results", () => {
  const setItem = vi.fn();
  const board = openBoard("desktop", () => ({
    getItem: () => JSON.stringify([task]),
    setItem,
  }));
  expect(board.restore("[]")).toBe("occupied");
  expect(() => board.change((current) => [...current, task])).toThrow();
  expect(setItem).not.toHaveBeenCalled();
});

it("keeps the original board when a reset or restore cannot save its backup", () => {
  const values = new Map<string, string>();
  let allowBackup = false;
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (!allowBackup && key.includes(":backup:")) throw new Error("Blocked");
      values.set(key, value);
    },
  };
  const board = openBoard("desktop", () => storage);
  values.set(board.key, "");
  expect(board.load().status).toBe("invalid");
  expect(() => board.reset()).toThrow("Blocked");
  expect(board.raw()).toBe("");
  expect(() => board.restore(JSON.stringify([task]))).toThrow("Blocked");
  expect(board.raw()).toBe("");
  allowBackup = true;
  expect(board.restore(JSON.stringify([task]))).toBe("restored");
  expect(board.load()).toEqual({ status: "ready", tasks: [task] });
  expect([...values].find(([key]) => key.startsWith(`${board.key}:backup:`))?.[1]).toBe("");
});

it.each(["{invalid", JSON.stringify([{ ...task, stage: "unknown" }])])(
  "can back up and reset invalid desktop data %s before applying a repaired copy",
  (invalid) => {
    const values = new Map<string, string>();
    const board = openBoard("desktop", () => ({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    }));
    values.set(board.key, invalid);
    expect(board.load().status).toBe("invalid");
    expect(board.restore(invalid)).toBe("invalid");
    expect(board.raw()).toBe(invalid);
    board.reset();
    expect(board.raw()).toBe("[]");
    const backups = [...values].filter(([key]) => key.startsWith(`${board.key}:backup:`));
    expect(backups.map(([, value]) => value)).toEqual([invalid]);
    expect(board.restore(JSON.stringify([task]))).toBe("restored");
    expect(board.load()).toEqual({ status: "ready", tasks: [task] });
    expect(values.get(backups[0][0])).toBe(invalid);
  },
);

it("can reopen the desktop board after storage access returns", () => {
  let blocked = true;
  const board = openBoard("desktop", () => {
    if (blocked) throw new DOMException("Blocked", "SecurityError");
    return { getItem: () => JSON.stringify([task]), setItem: vi.fn() };
  });
  expect(board.load().status).toBe("unavailable");
  blocked = false;
  expect(board.load()).toEqual({ status: "ready", tasks: [task] });
});

it("passes the latest saved task into the desktop draft guard before writing", () => {
  let raw = JSON.stringify([task]);
  const setItem = vi.fn();
  const board = openBoard("desktop", () => ({ getItem: () => raw, setItem }));
  const draft = board.load();
  if (draft.status !== "ready") throw new Error("Expected a loaded board");
  const latest = { ...task, note: "Saved in another window" };
  raw = JSON.stringify([latest]);
  const update = vi.fn(() => []);
  expect(
    board.change((current) => {
      expect(current).toEqual([latest]);
      if (getDraftIssue(draft.tasks[0], current)) return;
      return update();
    }),
  ).toBeUndefined();
  expect(update).not.toHaveBeenCalled();
  expect(setItem).not.toHaveBeenCalled();
  expect(board.raw()).toBe(raw);
});

it("leaves saved tasks untouched when an update is declined", () => {
  const tasks: Task[] = [{ id: "1", title: "Saved task", note: "", stage: "todo" }];
  const storage = { getItem: () => JSON.stringify(tasks), setItem: vi.fn() };
  const board = openBoard("desktop", () => storage);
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
  const board = openBoard("desktop", () => storage);
  values.set(board.key, "{broken");
  expect(board.load().status).toBe("invalid");
  const tasks = [{ id: "1", title: "Recovered task", note: "", stage: "todo" }];
  values.set(board.key, JSON.stringify(tasks));
  board.reset();
  expect(board.load()).toEqual({ status: "ready", tasks });
  expect([...values.keys()]).toEqual([board.key]);
});
