import { Database } from "bun:sqlite";
import { expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEventHub } from "../src/runner/event-hub";
import { openRunStore } from "../src/runner/store";

const decode = new TextDecoder();

test("a delayed subscriber observes committed chunks in order with the same snapshot cursor", async () => {
  const hub = createEventHub();
  const runs = openRunStore(":memory:", hub.publish);
  const signal = new AbortController();
  const reader = hub.subscribe(runs.list(), signal.signal)!.getReader();
  const read = async () => JSON.parse(decode.decode((await reader.read()).value).slice(6));
  try {
    const id = runs.submit();
    runs.start(id);
    runs.appendLog(id, "a".repeat(256 * 1024 - 1));
    runs.appendLog(id, "🙂");
    runs.appendLog(id, "ignored");
    runs.finish(id, 0, null);
    expect(await read()).toEqual({ type: "snapshot", runs: [] });
    expect(await read()).toMatchObject({ type: "run.updated", run: { id, status: "queued" } });
    expect(await read()).toMatchObject({ type: "run.updated", run: { id, status: "running" } });
    expect(await read()).toMatchObject({ type: "run.log", seq: 1, truncated: false });
    expect(await read()).toEqual({ type: "run.log", id, seq: 2, chunk: "", truncated: true });
    expect(await read()).toMatchObject({ type: "run.updated", run: { id, logTruncated: true } });
    expect(await read()).toMatchObject({ type: "run.updated", run: { id, status: "succeeded" } });
    expect(runs.get(id)).toMatchObject({
      detail: { logs: "a".repeat(256 * 1024 - 1), logTruncated: true },
      seq: 2,
    });
    signal.abort();
    expect(await reader.read()).toMatchObject({ done: true });
  } finally {
    hub.close();
    runs.close();
  }
});

test("slow subscribers are dropped without interrupting readers that keep up", async () => {
  const hub = createEventHub();
  const stalled = hub.subscribe([], new AbortController().signal)!.getReader();
  const live = hub.subscribe([], new AbortController().signal)!.getReader();
  try {
    await live.read();
    for (let seq = 1; seq <= 10; seq++) {
      hub.publish({
        type: "run.log",
        id: crypto.randomUUID(),
        seq,
        chunk: "a".repeat(256 * 1024),
        truncated: false,
      });
      expect((await live.read()).done).toBe(false);
    }
    expect(stalled.read()).rejects.toThrow("fell behind");
    hub.close();
    expect(await live.read()).toMatchObject({ done: true });
  } finally {
    hub.close();
  }
});

test("rebuilds unversioned run history and preserves version 2 records on reopen", () => {
  const directory = mkdtempSync(join(tmpdir(), "kipivo-run-store-"));
  const filename = join(directory, "runs.sqlite");
  try {
    {
      using legacy = new Database(filename);
      legacy.exec(`
        CREATE TABLE runs (id TEXT PRIMARY KEY, logs TEXT);
        INSERT INTO runs VALUES ('legacy', 'old output');
      `);
    }
    const runs = openRunStore(filename);
    let id: string;
    try {
      expect(runs.list()).toEqual([]);
      expect(runs.get("legacy")).toBeNull();
      id = runs.submit();
      runs.start(id);
      runs.appendLog(id, "new output");
      runs.finish(id, 0, null);
    } finally {
      runs.close();
    }
    {
      using db = new Database(filename, { readonly: true });
      expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: 2 });
    }
    const reopened = openRunStore(filename);
    try {
      expect(reopened.get(id)).toMatchObject({
        detail: { id, status: "succeeded", logs: "new output" },
        seq: 1,
      });
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("cancel and abort can interleave with publishing and repeated hub shutdown", async () => {
  const hub = createEventHub();
  const signal = new AbortController();
  const cancelled = hub.subscribe([], signal.signal)!.getReader();
  const aborted = hub.subscribe([], signal.signal)!.getReader();
  const live = Array.from({ length: 2 }, () =>
    hub.subscribe([], new AbortController().signal)!.getReader(),
  );
  const event = {
    type: "run.log",
    id: crypto.randomUUID(),
    seq: 1,
    chunk: "output",
    truncated: false,
  } as const;
  try {
    await Promise.all([aborted.read(), ...live.map((reader) => reader.read())]);
    const cancel = cancelled.cancel();
    signal.abort();
    hub.publish(event);
    hub.close();
    hub.close();
    await cancel;
    expect((await cancelled.read()).done).toBe(true);
    expect((await aborted.read()).done).toBe(true);
    for (const reader of live) {
      expect(decode.decode((await reader.read()).value)).toBe(`data: ${JSON.stringify(event)}\n\n`);
      expect((await reader.read()).done).toBe(true);
    }
  } finally {
    hub.close();
  }
});

test("a controller exception during publish or close is isolated to its subscriber", async () => {
  const hub = createEventHub();
  const broken = hub.subscribe([], new AbortController().signal)!.getReader();
  const closing = hub.subscribe([], new AbortController().signal)!.getReader();
  const live = hub.subscribe([], new AbortController().signal)!.getReader();
  const event = {
    type: "run.log",
    id: crypto.randomUUID(),
    seq: 1,
    chunk: "output",
    truncated: false,
  } as const;
  const controllerError = new Error("Test controller failure");
  try {
    await Promise.all([broken.read(), closing.read(), live.read()]);
    const enqueue = spyOn(
      ReadableStreamDefaultController.prototype,
      "enqueue",
    ).mockImplementationOnce(() => {
      throw controllerError;
    });
    try {
      hub.publish(event);
    } finally {
      enqueue.mockRestore();
    }
    await expect(broken.read()).rejects.toThrow(controllerError);
    expect(decode.decode((await live.read()).value)).toBe(`data: ${JSON.stringify(event)}\n\n`);
    const close = spyOn(ReadableStreamDefaultController.prototype, "close").mockImplementationOnce(
      () => {
        throw controllerError;
      },
    );
    try {
      hub.close();
    } finally {
      close.mockRestore();
    }
    expect((await live.read()).done).toBe(true);
  } finally {
    hub.close();
    await closing.cancel();
  }
});
