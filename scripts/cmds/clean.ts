import { defineStrictCommand } from "../internal/command";
import { execute } from "../internal/execute";

const taskCache = "node_modules/.vite/task-cache";

const outputPaths = [
  ".DS_Store",
  taskCache,
  "target",
  "apps/desktop/src-tauri/gen",
  "apps/storybook/playwright-report",
  "apps/storybook/test-results",
  "packages/i18n/project.inlang/cache",
  "tests/e2e/playwright-report",
  "tests/e2e/test-results",
];

const workspaceOutputs = new Bun.Glob(
  "{apps,packages,tests}/*/{.DS_Store,.nitro,.output,.tanstack,.vitest,coverage,dist}",
);

export default defineStrictCommand({
  meta: {
    name: "kpdev clean",
    description: "Remove ignored build outputs, caches, and test reports",
  },
  args: {
    "dry-run": { type: "boolean", short: "n", description: "Preview paths to remove" },
  },
  run(args) {
    const git = Bun.which("git");
    if (!git) throw new Error("Install Git to run kpdev clean.");

    const paths = [...outputPaths, ...workspaceOutputs.scanSync({ dot: true, onlyFiles: false })];
    // Git honors the index and ignore rules. Literal pathspecs keep cleanup within these paths.
    execute(git, [
      "clean",
      "-X",
      args["dry-run"] ? "-n" : "-f",
      // Descend into the ignored dependency directory to select only the task cache.
      "-e",
      "!/node_modules/",
      "-e",
      "!/node_modules/.vite/",
      "-e",
      `/${taskCache}/`,
      "--",
      ...paths.map((path) => `:(literal)${path}`),
    ]);
  },
});
