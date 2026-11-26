import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../internal/root";

const cdylib =
  process.platform === "win32"
    ? "kipivo_cli.dll"
    : process.platform === "darwin"
      ? "libkipivo_cli.dylib"
      : "libkipivo_cli.so";
const dist = join(ROOT, "apps/cli/dist");
mkdirSync(dist, { recursive: true });
copyFileSync(join(ROOT, "target/release", cdylib), join(dist, "kipivo.node"));
