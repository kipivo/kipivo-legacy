import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import manifest from "../package.json";

let root: string;
let launcher: string;
const binary = process.platform === "win32" ? "kipivo.exe" : "kipivo";
function installTestBinary(path: string) {
  if (process.platform === "win32") copyFileSync(process.execPath, path);
  else symlinkSync(process.execPath, path);
}
function run(args: string[], override?: string, runtime = "node") {
  return spawnSync(runtime, [launcher, ...args], {
    env: { ...process.env, KIPIVO_CLI_BIN: override ?? "" },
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
  const result = run(
    ["-e", "console.log(process.argv.at(-1)); process.exit(37)", "two words"],
    process.execPath,
  );
  expect(result.stdout.trim()).toBe("two words");
  expect(result.status).toBe(37);
});

test("a missing platform install explains how to recover", () => {
  const result = run(["--version"]);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("--include=optional");
});

test.each(["node", "bun"])("%s exits when the binary override does not exist", (runtime) => {
  const result = run(["--version"], join(root, "missing"), runtime);
  expect(result.error).toBeUndefined();
  expect(result.signal).toBeNull();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Cannot launch Kipivo");
  expect(result.stderr).toContain("ENOENT");
});

test("the optional package works outside a source checkout", () => {
  const suffix =
    process.platform === "linux" ? "-gnu" : process.platform === "win32" ? "-msvc" : "";
  const dir = join(
    root,
    "node_modules",
    `@kipivo/cli-${process.platform}-${process.arch}${suffix}`,
  );
  mkdirSync(join(dir, "bin"), { recursive: true });
  writeFileSync(join(dir, "package.json"), "{}");
  installTestBinary(join(dir, "bin", binary));
  expect(run(["-e", "console.log('optional')"]).stdout.trim()).toBe("optional");
  expect(run(["--version"], join(root, "missing")).status).toBe(1);
});

test.each(["apps/cli/dist", "target/release", "target/debug"])(
  "uses the checkout binary in %s",
  (dir) => {
    mkdirSync(join(root, "crates/cli"), { recursive: true });
    writeFileSync(join(root, "crates/cli/Cargo.toml"), "");
    mkdirSync(join(root, dir), { recursive: true });
    installTestBinary(join(root, dir, binary));
    expect(run(["-e", "console.log(42)"]).stdout.trim()).toBe("42");
  },
);
