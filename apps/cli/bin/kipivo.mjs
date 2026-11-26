#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const app = dirname(dirname(fileURLToPath(import.meta.url)));
const bin = process.platform === "win32" ? "kipivo.exe" : "kipivo";
const suffix = { linux: "-gnu", win32: "-msvc" }[process.platform] ?? "";
const name = `@kipivo/cli-${process.platform}-${process.arch}${suffix}`;

function resolveBinary() {
  if (process.env.KIPIVO_CLI_BIN) return resolve(process.env.KIPIVO_CLI_BIN);
  try {
    const installed = join(dirname(require.resolve(`${name}/package.json`)), "bin", bin);
    if (existsSync(installed)) return installed;
  } catch (error) {
    if (error?.code !== "MODULE_NOT_FOUND") throw error;
  }
  const root = resolve(app, "../..");
  if (existsSync(join(root, "crates/cli/Cargo.toml")) && app === join(root, "apps/cli")) {
    return [join(app, "dist"), join(root, "target/release"), join(root, "target/debug")]
      .map((dir) => join(dir, bin))
      .find((file) => existsSync(file));
  }
}

const binary = resolveBinary();
if (!binary) {
  console.error(
    `Kipivo binary missing for ${name}. Install with npm --include=optional on a supported platform, or build the CLI in the checkout.`,
  );
  process.exitCode = 1;
} else {
  const child = spawn(binary, process.argv.slice(2), { stdio: "inherit" });
  const forward = (signal) => {
    // The Windows console already delivers Ctrl+C to both processes. Sending
    // SIGINT with child.kill() there forcibly terminates the native runner.
    if (process.platform !== "win32" || signal !== "SIGINT") child.kill(signal);
  };
  const signals = ["SIGINT", "SIGTERM", ...(process.platform === "win32" ? [] : ["SIGHUP"])];
  for (const signal of signals) process.on(signal, forward);
  function detach() {
    for (const signal of signals) process.off(signal, forward);
  }
  child.on("error", (error) => {
    detach();
    console.error(`Cannot launch Kipivo: ${error.message}`);
    process.exitCode = 1;
  });
  child.on("close", (code, signal) => {
    detach();
    if (signal) process.kill(process.pid, signal);
    else process.exitCode = code !== null && code >= 0 ? code : 1;
  });
}
