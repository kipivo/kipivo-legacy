import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

const destination = process.argv[2];
if (!destination) throw new Error("Usage: bun scripts/internal/docker-manifests.ts <directory>");

const root = (await Bun.file("package.json").json()) as { workspaces: { packages: string[] } };
const files = ["package.json", "bun.lock", "bunfig.toml"];

for (const pattern of root.workspaces.packages) {
  const manifests = new Bun.Glob(`${pattern}/package.json`);
  for await (const path of manifests.scan({ onlyFiles: true })) files.push(path);
}

for (const path of files) {
  const target = join(destination, path);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(path, target);
}
