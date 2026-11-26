import { Database } from "bun:sqlite";
import { once } from "node:events";
import { join } from "node:path";
import { openRunStore } from "../../src/runner/store";

const home = process.argv[2]!;
const filename = join(home, "runs.sqlite");
using lock = new Database(join(home, "runner.lock.sqlite"));
lock.exec("BEGIN IMMEDIATE");
const store = openRunStore(filename);
try {
  for (let index = 0; index < 21; index++) {
    const id = store.submit();
    store.start(id);
    store.finish(id, 0, null);
  }
  const finished = store.submit();
  store.start(finished);
  store.appendLog(finished, "first\n");
  store.appendLog(finished, "second 🐈\0tail");
  store.finish(finished, 1, "timeout");
  const running = store.submit();
  store.start(running);
  store.appendLog(running, "a".repeat(256 * 1024 - 1));
  store.appendLog(running, "猫");
  using writer = new Database(filename);
  writer.exec("BEGIN IMMEDIATE; UPDATE runs SET status = 'failed' WHERE status = 'running';");
  console.log(
    JSON.stringify({
      list: store.list(),
      finished: store.get(finished)!.detail,
      running: store.get(running)!.detail,
    }),
  );
  // Keep the uncommitted write, WAL files, and Bun host lock active during Go reads.
  process.stdin.resume();
  await once(process.stdin, "end");
  writer.exec("ROLLBACK");
} finally {
  store.close();
  lock.exec("ROLLBACK");
}
