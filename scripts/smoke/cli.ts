import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { ROOT } from "../internal/root";
import { runSmoke } from "../internal/smoke-process";

async function waitFor(
  description: string,
  signal: AbortSignal,
  ready: () => boolean | Promise<boolean>,
) {
  const deadline = Date.now() + 10_000;
  do {
    signal.throwIfAborted();
    if (await ready()) return;
    await delay(50, undefined, { signal });
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${description}`);
}

process.exitCode = await runSmoke(async (run, signal) => {
  const app = join(ROOT, "apps/cli");
  const { bin, version } = await Bun.file(join(app, "package.json")).json();
  const launcher = join(app, bin.kipivo);
  const checkout = await mkdtemp(join(tmpdir(), "kipivo-cli-smoke-"));
  const home = join(checkout, "state");
  const env = {
    ...process.env,
    KIPIVO_HOME: home,
    KIPIVO_CLI_ADDON: join(app, "dist/kipivo.node"),
  };
  const connectionFile = join(home, "runner.json");
  const options = { env, stdout: "pipe" } as const;
  const cli = async (...args: string[]) =>
    (await run([process.execPath, launcher, ...args], options)).stdout.trim();

  try {
    assert.equal(await cli("--version"), version);
    const wrapper = await run(
      [process.execPath, "run", "--silent", "kpdev", "runner", "-v"],
      options,
    );
    assert.equal(wrapper.stdout.trim(), version);

    await mkdir(join(checkout, "apps/web"), { recursive: true });
    await Bun.write(join(checkout, "apps/web/package.json"), "{}");
    await Bun.write(
      join(checkout, "package.json"),
      JSON.stringify({
        name: "@kipivo/monorepo",
        workspaces: ["apps/*"],
        scripts: { check: "echo smoke-check-passed" },
      }),
    );

    const runner = Bun.spawn([process.execPath, launcher, "serve", "--port", "0"], {
      cwd: checkout,
      env,
      stdout: "inherit",
      stderr: "inherit",
    });
    let id: string;
    try {
      await waitFor("runner startup", signal, () => {
        assert(
          runner.exitCode === null && runner.signalCode === null,
          "Runner exited before startup",
        );
        return existsSync(connectionFile);
      });
      id = await cli("run", "check");
      await waitFor(`check ${id} to finish`, signal, async () => {
        const { status } = JSON.parse(await cli("status", id));
        assert.notEqual(status, "failed", `Check ${id} failed`);
        return status === "succeeded";
      });
      assert.match(await cli("logs", id), /^smoke-check-passed\r?$/m);
    } finally {
      runner.kill("SIGTERM");
      const forceStop = setTimeout(() => runner.kill("SIGKILL"), 5000);
      const exitCode = await runner.exited.finally(() => clearTimeout(forceStop));
      assert.equal(exitCode, 0, "Runner should exit cleanly on SIGTERM");
    }
    assert(!existsSync(connectionFile), "Runner should remove runner.json on shutdown");
    const history: { id: string }[] = JSON.parse(await cli("list"));
    assert(
      history.some((entry) => entry.id === id),
      `Missing check ${id} from offline history`,
    );
  } finally {
    await rm(checkout, { recursive: true, force: true });
  }
});
