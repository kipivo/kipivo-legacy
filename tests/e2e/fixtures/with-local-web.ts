import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { availablePort, healthy, launch, repoRoot } from "./process";

const temporary = await mkdtemp(join(tmpdir(), "kipivo-e2e-web-"));
const runnerHome = join(temporary, "state");
const port = await availablePort();
const origin = `http://127.0.0.1:${port}`;
const web = launch(
  ["run", "vite", "dev", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  join(repoRoot, "apps/web"),
  { KIPIVO_HOME: runnerHome, KIPIVO_E2E_VITE_CACHE_DIR: "node_modules/.vite-e2e" },
);

try {
  await web.waitFor(() => healthy(origin));
  // Prime the SSR and client module graph before parallel workers connect.
  await fetch(origin, { signal: AbortSignal.timeout(15_000) }).catch(() => {});

  const exitCode = await new Promise<number>((resolve, reject) => {
    const child = spawn(process.execPath, ["run", "playwright", "test", ...process.argv.slice(2)], {
      stdio: "inherit",
      env: {
        ...process.env,
        E2E_LOCAL_WEB_ORIGIN: origin,
        E2E_LOCAL_WEB_HOME: runnerHome,
      },
    });
    const forward = (signal: NodeJS.Signals) => {
      child.kill(signal);
    };
    process.on("SIGINT", forward);
    process.on("SIGTERM", forward);
    child.once("error", (error) => {
      process.off("SIGINT", forward);
      process.off("SIGTERM", forward);
      reject(error);
    });
    child.once("exit", (code, signal) => {
      process.off("SIGINT", forward);
      process.off("SIGTERM", forward);
      resolve(code ?? (signal ? 1 : 0));
    });
  });
  process.exitCode = exitCode;
} finally {
  await web.stop();
  await rm(temporary, { recursive: true, force: true });
}
