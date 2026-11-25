import { defineCommand, runCommand } from "citty";
import { spawnSync } from "node:child_process";
import { constants } from "node:os";
import { execute } from "../internal/execute";
import { createTaskCommands, splitTaskArgs } from "../internal/task-commands";
import turbo from "./turbo";

type TestTask = (args: string[]) => void | Promise<void>;

function runInE2e(args: string[]) {
  execute(process.execPath, ["run", "--cwd", "tests/e2e", ...args]);
}

function storybookTest(script: string): TestTask {
  return (args) => execute(process.execPath, ["run", "--cwd", "apps/storybook", script, ...args]);
}

function playwrightTest({
  projects,
  build = [],
  options = [],
  script = "test:e2e",
}: {
  projects: string[];
  build?: string[];
  options?: string[];
  script?: string;
}): TestTask {
  return (args) => {
    if (build.length) {
      const { error, signal, status } = spawnSync(
        process.execPath,
        ["run", "build", ...build.map((name) => `--filter=${name}`)],
        { stdio: "inherit" },
      );
      if (error) throw error;
      if (status !== 0) {
        process.exitCode = status ?? (signal ? 128 + constants.signals[signal] : 1);
        return;
      }
    }

    runInE2e([script, ...projects.map((name) => `--project=${name}`), ...options, ...args]);
  };
}

const e2eTasks = {
  core: playwrightTest({
    script: "test:e2e:web",
    projects: ["api", "web-journeys"],
    build: ["api", "kipivo"],
  }),
  ui: playwrightTest({ script: "test:e2e:web", projects: ["web-ui"] }),
  all: (args) => {
    const bash = Bun.which("bash");
    if (!bash) throw new Error("Install Bash to run the full end-to-end suite.");
    execute(bash, ["tests/e2e/run-all.sh", ...args]);
  },
  install: (args) => runInE2e(["playwright", "install", "chromium", ...args]),
} satisfies Record<string, TestTask>;

const testTasks = {
  e2e: e2eTasks.core,
  "e2e:ui": e2eTasks.ui,
  "e2e:all": e2eTasks.all,
  "e2e:install": e2eTasks.install,
  auth: playwrightTest({
    projects: ["auth-api", "auth", "auth-ui"],
    build: ["web", "api"],
    options: ["--workers=3"],
  }),
  resources: playwrightTest({ projects: ["resources"], build: ["api"] }),
  stories: storybookTest("test:stories"),
  ui: storybookTest("test:ui"),
  "ui:install": storybookTest("test:ui:install"),
} satisfies Record<string, TestTask>;

function stripBunSeparator(args: string[]) {
  // Keep the leading separator handling of the former Bun scripts.
  return args[0] === "--" ? args.slice(1) : args;
}

function defineTestCommand(
  meta: { name: string; description: string },
  tasks: Record<string, TestTask>,
  defaultTask: TestTask,
) {
  return defineCommand({
    meta,
    async run({ rawArgs }) {
      const { words, options } = splitTaskArgs(rawArgs);
      const command = createTaskCommands(
        Object.keys(tasks).sort(),
        options,
        (name, args) => tasks[name](stripBunSeparator(args)),
        { meta, run: (args) => defaultTask(stripBunSeparator(args)) },
      );
      await runCommand(command, { rawArgs: words });
    },
  });
}

export const e2e = defineTestCommand(
  { name: "kpdev e2e", description: "Run the full end-to-end suite or a focused E2E task" },
  e2eTasks,
  e2eTasks.all,
);

export default defineTestCommand(
  { name: "kpdev test", description: "Run the test task" },
  testTasks,
  async (args) => {
    await runCommand(turbo, { rawArgs: ["run", "test", ...args] });
  },
);
