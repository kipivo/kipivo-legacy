import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import type { RunnerStreamEvent, RunSummary } from "@kipivo/runtime/runs";

const SCHEMA_VERSION = 2;
const MAX_LOG_BYTES = 256 * 1024;

const runFields =
  "id, kind, status, createdAt, startedAt, finishedAt, exitCode, error, logTruncated";
const createChunks = `
  CREATE TABLE run_log_chunks (
    runId TEXT NOT NULL REFERENCES runs(id), seq INTEGER NOT NULL, chunk TEXT NOT NULL,
    PRIMARY KEY (runId, seq)
  );
`;

type Row = Omit<RunSummary, "logTruncated"> & { logTruncated: number };
const summary = (row: Row): RunSummary => ({ ...row, logTruncated: Boolean(row.logTruncated) });

function migrate(db: Database) {
  const { user_version: version } = db
    .query<{ user_version: number }, []>("PRAGMA user_version")
    .get()!;
  if (version === SCHEMA_VERSION) return;
  if (version < 0 || version > SCHEMA_VERSION) {
    throw new Error(
      `Unsupported runs database schema version ${version} (max supported: ${SCHEMA_VERSION})`,
    );
  }

  const tables = db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN ('runs', 'run_log_chunks')",
    )
    .all();
  if (version === 0 && tables.length === 0) {
    db.exec(`
      CREATE TABLE runs (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'check', status TEXT NOT NULL,
        createdAt TEXT NOT NULL, startedAt TEXT, finishedAt TEXT, exitCode INTEGER,
        error TEXT, logTruncated INTEGER NOT NULL DEFAULT 0
      );
      ${createChunks}
    `);
  } else if (tables.length === 1 && tables[0]?.name === "runs") {
    // The inline-log store shipped before user_version was set.
    db.query(`SELECT ${runFields}, logs FROM runs LIMIT 0`).all();
    db.exec(`
      ${createChunks}
      INSERT INTO run_log_chunks (runId, seq, chunk)
        SELECT id, 1, logs FROM runs WHERE length(CAST(logs AS BLOB)) > 0;
      ALTER TABLE runs DROP COLUMN logs;
    `);
  } else {
    throw new Error(`Unexpected runs database schema for version ${version}`);
  }
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

export function openRunStore(filename: string, publish?: (event: RunnerStreamEvent) => void) {
  const db = new Database(filename);
  try {
    db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    db.transaction(() => migrate(db)).immediate();
    const journal = db.query<{ journal_mode: string }, []>("PRAGMA journal_mode = WAL").get();
    if (filename !== ":memory:" && journal?.journal_mode !== "wal") {
      throw new Error("Could not enable WAL for the runs database.");
    }
    // Open the WAL and its shared-memory index before a reader can attach.
    db.query("PRAGMA user_version").get();
  } catch (error) {
    db.close();
    throw error;
  }
  const find = db.query<Row, [string]>(`SELECT ${runFields} FROM runs WHERE id = ?`);
  const list = db.query<Row, []>(
    `SELECT ${runFields} FROM runs ORDER BY createdAt DESC, rowid DESC LIMIT 20`,
  );
  const chunks = db.query<{ seq: number; chunk: string }, [string]>(
    "SELECT seq, chunk FROM run_log_chunks WHERE runId = ? ORDER BY seq",
  );
  const addChunk = db.query("INSERT INTO run_log_chunks (runId, seq, chunk) VALUES (?, ?, ?)");
  const truncate = db.query("UPDATE runs SET logTruncated = 1 WHERE id = ?");
  const insert = db.query("INSERT INTO runs (id, status, createdAt) VALUES (?, 'queued', ?)");
  const start = db.query("UPDATE runs SET status = 'running', startedAt = ? WHERE id = ?");
  const finish = db.query(`
    UPDATE runs SET status = ?, exitCode = ?, error = ?, finishedAt = ? WHERE id = ?
  `);
  const active = new Map<string, { bytes: number; seq: number; truncated: boolean }>();
  const append = db.transaction((id: string, seq: number, chunk: string, truncated: boolean) => {
    addChunk.run(id, seq, chunk);
    if (truncated) truncate.run(id);
  });

  function updated(id: string) {
    const row = find.get(id);
    if (row) publish?.({ type: "run.updated", run: summary(row) });
  }

  return {
    submit() {
      const id = randomUUID();
      insert.run(id, new Date().toISOString());
      active.set(id, { bytes: 0, seq: 0, truncated: false });
      updated(id);
      return id;
    },
    start(id: string) {
      start.run(new Date().toISOString(), id);
      updated(id);
    },
    finish(id: string, exitCode: number | null, error: string | null) {
      finish.run(
        exitCode === 0 && error === null ? "succeeded" : "failed",
        exitCode,
        error,
        new Date().toISOString(),
        id,
      );
      active.delete(id);
      updated(id);
    },
    interruptUnfinished() {
      db.query(`
        UPDATE runs SET status = 'failed', error = 'interrupted', finishedAt = ?
        WHERE status IN ('queued', 'running')
      `).run(new Date().toISOString());
      active.clear();
    },
    appendLog(id: string, text: string) {
      const state = active.get(id);
      if (!state || state.truncated || !text) return;
      const bytes = Buffer.from(text);
      let end = Math.min(bytes.length, MAX_LOG_BYTES - state.bytes);
      if (end < bytes.length) {
        while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
      }
      const chunk = bytes.toString("utf8", 0, end);
      const truncated = end < bytes.length;
      const seq = state.seq + 1;
      append(id, seq, chunk, truncated);
      state.bytes += end;
      state.seq = seq;
      state.truncated = truncated;
      publish?.({ type: "run.log", id, seq, chunk, truncated });
      if (truncated) updated(id);
    },
    get(id: string) {
      const row = find.get(id);
      if (!row) return null;
      const log = chunks.all(id);
      return {
        detail: { ...summary(row), logs: log.map(({ chunk }) => chunk).join("") },
        seq: log.at(-1)?.seq ?? 0,
      };
    },
    list() {
      return list.all().map(summary);
    },
    close() {
      db.close();
    },
  };
}

export type RunStore = ReturnType<typeof openRunStore>;
