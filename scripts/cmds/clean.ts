import { defineCommand, renderUsage } from "citty";
import { execute } from "../internal/execute";

const outputPaths = [
  ".DS_Store",
  ".turbo",
  "target",
  "scripts/.turbo",
  "apps/desktop/src-tauri/target",
  "apps/storybook/playwright-report",
  "apps/storybook/test-results",
  "packages/i18n/project.inlang/cache",
  "tests/e2e/playwright-report",
  "tests/e2e/test-results",
];

const workspaceOutputs = new Bun.Glob(
  "{apps,packages,tests}/*/{.DS_Store,.nitro,.output,.tanstack,.turbo,.vitest,coverage,dist}",
);

export default defineCommand({
  meta: {
    name: "kpdev clean",
    description: "Remove ignored build outputs, caches, and test reports",
  },
  args: {
    "dry-run": { type: "boolean", alias: "n", description: "Preview paths to remove" },
    help: { type: "boolean", alias: "h", description: "Show command help" },
  },
  async run({ cmd, args, rawArgs }) {
    if (args.help) {
      console.log(await renderUsage(cmd));
      return;
    }
    const unknown = rawArgs.find((arg) => arg !== "--dry-run" && arg !== "-n");
    if (unknown !== undefined) throw new Error(`Unknown clean argument "${unknown}".`);

    const git = Bun.which("git");
    if (!git) throw new Error("Install Git to run kpdev clean.");

    const paths = [...outputPaths, ...workspaceOutputs.scanSync({ dot: true, onlyFiles: false })];
    // Git honors the index and ignore rules. Literal pathspecs keep cleanup within these paths.
    execute(git, [
      "clean",
      "-X",
      args["dry-run"] ? "-n" : "-f",
      "--",
      ...paths.map((path) => `:(literal)${path}`),
    ]);
  },
});
