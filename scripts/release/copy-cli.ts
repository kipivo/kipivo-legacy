import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../internal/root";

const binary = process.platform === "win32" ? "kipivo.exe" : "kipivo";
const dist = join(ROOT, "apps/cli/dist");
mkdirSync(dist, { recursive: true });
copyFileSync(join(ROOT, "target/release", binary), join(dist, binary));
