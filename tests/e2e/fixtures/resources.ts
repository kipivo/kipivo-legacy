import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { test as base } from "@playwright/test";

const exec = promisify(execFile);

async function docker(args: string[], timeout = 10_000) {
  return (await exec("docker", args, { timeout })).stdout.trim();
}

async function removeContainer(name: string) {
  try {
    await docker(["rm", "--force", "--volumes", name]);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("No such container")) throw error;
  }
}

async function publishedPort(name: string, containerPort: number) {
  const binding = await docker(["port", name, `${containerPort}/tcp`]);
  const match = /^127\.0\.0\.1:(\d+)$/.exec(binding);
  if (!match) throw new Error(`Expected a loopback port for ${name}, received ${binding}`);
  return match[1];
}

async function waitForService(
  name: string,
  containerPort: number,
  ready: (port: string) => Promise<boolean>,
) {
  const deadline = Date.now() + 60_000;
  let port: string | undefined;
  let lastError: unknown;
  let state = "running";
  while (Date.now() < deadline) {
    try {
      port ??= await publishedPort(name, containerPort);
      if (await ready(port)) return port;
    } catch (error) {
      lastError = error;
    }
    state = await docker(["inspect", "--format", "{{.State.Status}}", name]);
    if (state !== "running") break;
    await delay(250);
  }
  const logs = await exec("docker", ["logs", "--tail", "50", name], { timeout: 10_000 });
  throw new Error(
    `${name} did not become ready (container ${state})\n${logs.stdout}${logs.stderr}`,
    {
      cause: lastError,
    },
  );
}

export const test = base.extend<{}, { redisUrl: string }>({
  redisUrl: [
    // eslint-disable-next-line no-empty-pattern -- Playwright parses fixture dependencies from this parameter.
    async ({}, use) => {
      const name = `kipivo-e2e-redis-${randomUUID()}`;
      try {
        await docker(
          [
            "run",
            "--detach",
            "--name",
            name,
            "--publish",
            "127.0.0.1::6379",
            "redis:8-alpine",
            "redis-server",
            "--save",
            "",
            "--appendonly",
            "no",
          ],
          300_000,
        );
        const port = await waitForService(
          name,
          6379,
          async () => (await docker(["exec", name, "redis-cli", "PING"])) === "PONG",
        );
        await use(`redis://127.0.0.1:${port}`);
      } finally {
        await removeContainer(name);
      }
    },
    { scope: "worker", timeout: 390_000 },
  ],
});

export { expect } from "@playwright/test";
