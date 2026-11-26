import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openRunStore } from "../src/runner/store";

function withStorePath(run: (filename: string) => void) {
  const directory = mkdtempSync(join(tmpdir(), "kipivo-run-store-"));
  try {
    run(join(directory, "runs.sqlite"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("initializes version 2 with WAL and preserves a newly created run on reopen", () => {
  withStorePath((filename) => {
    const store = openRunStore(filename);
    try {
      using db = new Database(filename, { readonly: true });
      expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: 2 });
      expect(db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
      const id = store.submit();
      store.start(id);
      store.appendLog(id, "new output");
      store.finish(id, 0, null);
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
      store.close();
    }
  });
});

test.each([0, 1])("migrates version %i inline logs without discarding legacy runs", (version) => {
  withStorePath((filename) => {
    {
      using db = new Database(filename);
      db.exec(`
        CREATE TABLE runs (
          id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'check', status TEXT NOT NULL,
          createdAt TEXT NOT NULL, startedAt TEXT, finishedAt TEXT, exitCode INTEGER,
          error TEXT, logTruncated INTEGER NOT NULL DEFAULT 0, logs TEXT NOT NULL DEFAULT ''
        );
        INSERT INTO runs (id, status, createdAt, startedAt, finishedAt, exitCode, error, logTruncated, logs)
          VALUES ('legacy', 'failed', '1', '2', '3', 1, 'timeout', 1, 'old output 🐈'),
                 ('empty', 'queued', '1', NULL, NULL, NULL, NULL, 0, '');
        PRAGMA user_version = ${version};
      `);
    }
    const store = openRunStore(filename);
    try {
      expect(store.list().map(({ id }) => id)).toEqual(["empty", "legacy"]);
      expect(store.get("legacy")).toEqual({
        detail: {
          id: "legacy",
          kind: "check",
          status: "failed",
          createdAt: "1",
          startedAt: "2",
          finishedAt: "3",
          exitCode: 1,
          error: "timeout",
          logTruncated: true,
          logs: "old output 🐈",
        },
        seq: 1,
      });
      expect(store.get("empty")).toMatchObject({ detail: { logs: "" }, seq: 0 });
      using db = new Database(filename, { readonly: true });
      expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: 2 });
    } finally {
      store.close();
    }
  });
});

test("rejects future database versions without changing tables, data, or journal mode", () => {
  withStorePath((filename) => {
    const store = openRunStore(filename);
    const id = store.submit();
    store.appendLog(id, "saved log");
    store.close();
    using db = new Database(filename);
    db.exec("PRAGMA user_version = 99; PRAGMA journal_mode = DELETE;");
    const schema = () => db.query("SELECT name, sql FROM sqlite_schema ORDER BY name").all();
    const before = schema();
    expect(() => openRunStore(filename)).toThrow("Unsupported runs database schema version 99");
    expect(schema()).toEqual(before);
    expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: 99 });
    expect(db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "delete" });
    expect(db.query("SELECT id FROM runs").get()).toEqual({ id });
    expect(db.query("SELECT chunk FROM run_log_chunks").get()).toEqual({ chunk: "saved log" });
  });
});

test("leaves an unrecognized legacy layout intact after a failed migration", () => {
  withStorePath((filename) => {
    using db = new Database(filename);
    db.exec(
      "CREATE TABLE runs (id TEXT PRIMARY KEY, logs TEXT); INSERT INTO runs VALUES ('old', 'log')",
    );
    expect(() => openRunStore(filename)).toThrow();
    expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: 0 });
    expect(db.query("SELECT * FROM runs").all()).toEqual([{ id: "old", logs: "log" }]);
    expect(
      db.query("SELECT name FROM sqlite_schema WHERE name = 'run_log_chunks'").get(),
    ).toBeNull();
  });
});
