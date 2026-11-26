import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import manifest from "../package.json";

let root: string;
let launcher: string;

function writeMockAddon(path: string) {
  writeFileSync(
    path,
    `module.exports = {
      async runCli(args) {
        console.log(args.at(-1) ?? "");
        return 37;
      },
      requestShutdown() {},
    };\n`,
  );
}

function run(args: string[], override?: string, runtime = "node") {
  return spawnSync(runtime, [launcher, ...args], {
    env: { ...process.env, KIPIVO_CLI_ADDON: override ?? "" },
    encoding: "utf8",
    timeout: 5000,
    killSignal: "SIGKILL",
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kipivo-launcher-"));
  launcher = join(root, "apps/cli/bin/kipivo.mjs");
  mkdirSync(dirname(launcher), { recursive: true });
  copyFileSync(new URL("../bin/kipivo.mjs", import.meta.url), launcher);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("both command aliases forward arguments, output, and exit status", () => {
  expect(manifest.bin.kpvo).toBe(manifest.bin.kipivo);
  const mock = join(root, "mock-addon.cjs");
  writeMockAddon(mock);
  const result = run(["--flag", "two words"], mock);
  expect(result.stdout.trim()).toBe("two words");
  expect(result.status).toBe(37);
});

test("a missing platform install explains how to recover", () => {
  const result = run(["--version"]);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("--include=optional");
});

test.each(["node", "bun"])("%s exits when the addon override does not exist", (runtime) => {
  const result = run(["--version"], join(root, "missing.node"), runtime);
  expect(result.error).toBeUndefined();
  expect(result.signal).toBeNull();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Cannot load Kipivo native addon");
});

test("the optional package is resolved outside a source checkout", () => {
  const suffix =
    process.platform === "linux" ? "-gnu" : process.platform === "win32" ? "-msvc" : "";
  const dir = join(
    root,
    "node_modules",
    `@kipivo/cli-${process.platform}-${process.arch}${suffix}`,
  );
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), "{}");
  writeFileSync(join(dir, "kipivo.node"), "not-a-real-binary");
  const result = run(["--version"]);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Cannot load Kipivo native addon");
  expect(result.stderr).not.toContain("--include=optional");
});

test.each(["apps/cli/dist", "target/release", "target/debug"])(
  "resolves the checkout addon in %s",
  (dir) => {
    mkdirSync(join(root, "crates/cli"), { recursive: true });
    writeFileSync(join(root, "crates/cli/Cargo.toml"), "");
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "kipivo.node"), "not-a-real-binary");
    const result = run(["--version"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Cannot load Kipivo native addon");
    expect(result.stderr).not.toContain("--include=optional");
  },
);
