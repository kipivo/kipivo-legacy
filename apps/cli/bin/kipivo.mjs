#!/usr/bin/env node
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const app = dirname(dirname(fileURLToPath(import.meta.url)));
const addonFile = "kipivo.node";
const suffix = { linux: "-gnu", win32: "-msvc" }[process.platform] ?? "";
const name = `@kipivo/cli-${process.platform}-${process.arch}${suffix}`;

function resolveAddon() {
  if (process.env.KIPIVO_CLI_ADDON) return resolve(process.env.KIPIVO_CLI_ADDON);
  try {
    const installed = join(dirname(require.resolve(`${name}/package.json`)), addonFile);
    if (existsSync(installed)) return installed;
  } catch (error) {
    if (error?.code !== "MODULE_NOT_FOUND") throw error;
  }
  const root = resolve(app, "../..");
  if (existsSync(join(root, "crates/cli/Cargo.toml")) && app === join(root, "apps/cli")) {
    return [join(app, "dist"), join(root, "target/release"), join(root, "target/debug")]
      .map((dir) => join(dir, addonFile))
      .find((file) => existsSync(file));
  }
}

const addonPath = resolveAddon();
if (!addonPath) {
  console.error(
    `Kipivo native addon missing for ${name}. Install with npm --include=optional on a supported platform, or build the CLI in the checkout.`,
  );
  process.exitCode = 1;
} else {
  let addon;
  try {
    addon = require(addonPath);
  } catch (error) {
    console.error(`Cannot load Kipivo native addon: ${error?.message ?? error}`);
    process.exitCode = 1;
  }
  if (addon) {
    const onSignal = () => {
      try {
        addon.requestShutdown?.();
      } catch {
        // Ignore shutdown errors if the runtime is already tearing down.
      }
    };
    const signals = ["SIGINT", "SIGTERM", ...(process.platform === "win32" ? [] : ["SIGHUP"])];
    for (const signal of signals) process.on(signal, onSignal);
    try {
      const code = await addon.runCli(process.argv.slice(2));
      process.exitCode = typeof code === "number" && code >= 0 ? code : 1;
    } catch (error) {
      console.error(`Kipivo command failed: ${error?.message ?? error}`);
      process.exitCode = 1;
    } finally {
      for (const signal of signals) process.off(signal, onSignal);
    }
  }
}
