import { runSmoke } from "../internal/smoke-process";

const image = process.argv[2];
if (process.argv.length !== 3 || !image) {
  console.error("Usage: bun scripts/smoke/image-files.ts <image>");
  process.exit(2);
}

const NODE_MODULES = /(^|\/)node_modules(\/|$)/;
const FORBIDDEN = /(^|\/)(\.git|\.env(\.[^/]+)?)(\/|$)/;

process.exitCode = await runSmoke(async (run) => {
  const { stdout } = await run(["docker", "create", "--pull", "never", "--", image], {
    stdout: "pipe",
  });
  const container = stdout.trim();
  try {
    const exporter = Bun.spawn(["docker", "export", container], {
      stdout: "pipe",
      stderr: "inherit",
    });
    const lister = Bun.spawn(["tar", "-tf", "-"], {
      stdin: exporter.stdout,
      stdout: "pipe",
      stderr: "inherit",
    });
    const [listOutput, exportCode, listCode] = await Promise.all([
      new Response(lister.stdout).text(),
      exporter.exited,
      lister.exited,
    ]);
    if (exportCode !== 0 || listCode !== 0) {
      throw new Error(`Could not inspect image filesystem for ${image}`);
    }
    const unexpected = listOutput
      .split(/\r?\n/)
      .filter((entry) => entry && !NODE_MODULES.test(entry) && FORBIDDEN.test(entry));
    if (unexpected.length > 0) {
      throw new Error(`Found checkout or dotenv files in ${image}\n${unexpected.join("\n")}`);
    }
    console.log(`Image filesystem check passed for ${image}`);
  } finally {
    await run(["docker", "rm", "--volumes", container], { stdout: "ignore" }).catch(() => {});
  }
});
