import { chmodSync, copyFileSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ROOT } from "../internal/root";

// A native runner for each target also verifies that its executable starts.
const platforms = [
  { platform: "darwin-arm64", target: "aarch64-apple-darwin", runner: "macos-15" },
  { platform: "darwin-x64", target: "x86_64-apple-darwin", runner: "macos-15-intel" },
  { platform: "linux-x64-gnu", target: "x86_64-unknown-linux-gnu", runner: "ubuntu-22.04" },
  { platform: "linux-arm64-gnu", target: "aarch64-unknown-linux-gnu", runner: "ubuntu-22.04-arm" },
  { platform: "win32-x64-msvc", target: "x86_64-pc-windows-msvc", runner: "windows-2025" },
];

const { values } = parseArgs({
  options: {
    matrix: { type: "boolean" },
    version: { type: "string" },
    artifacts: { type: "string", default: join(ROOT, "target/cli-artifacts") },
    output: { type: "string", default: join(ROOT, "target/npm") },
  },
});

if (values.matrix) {
  console.log(JSON.stringify({ include: platforms }));
} else {
  const launcher = await Bun.file(join(ROOT, "apps/cli/package.json")).json();
  const version = values.version;
  if (!version || version !== launcher.version)
    throw new Error(`Expected CLI release version ${launcher.version}`);
  const optionalDependencies = launcher.optionalDependencies as Record<string, string>;
  if (
    Object.keys(optionalDependencies).length !== platforms.length ||
    platforms.some(({ platform }) => optionalDependencies[`@kipivo/cli-${platform}`] !== version)
  ) {
    throw new Error("The launcher must depend on the release version of every CLI platform");
  }
  for (const { platform } of platforms) {
    const [os, cpu] = platform.split("-");
    const name = `@kipivo/cli-${platform}`;
    const dir = join(values.output, platform);
    const bin = os === "win32" ? "kipivo.exe" : "kipivo";
    mkdirSync(join(dir, "bin"), { recursive: true });
    copyFileSync(join(values.artifacts, platform, bin), join(dir, "bin", bin));
    chmodSync(join(dir, "bin", bin), 0o755);
    const manifest = {
      name,
      version,
      license: launcher.license,
      repository: { ...launcher.repository, directory: "crates/cli" },
      os: [os],
      cpu: [cpu],
      ...(os === "linux" && { libc: ["glibc"] }),
      files: ["bin"],
    };
    writeFileSync(join(dir, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
    copyFileSync(join(ROOT, "LICENSE"), join(dir, "LICENSE"));
  }
  const dir = join(values.output, "kipivo");
  cpSync(join(ROOT, "apps/cli/bin"), join(dir, "bin"), { recursive: true });
  copyFileSync(join(ROOT, "LICENSE"), join(dir, "LICENSE"));
  const { name, bin, type, files, description, license, repository } = launcher;
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify(
      { name, version, bin, type, files, description, license, repository, optionalDependencies },
      null,
      2,
    ) + "\n",
  );
}
