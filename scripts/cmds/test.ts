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
}: {
  projects: string[];
  build?: string[];
  options?: string[];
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

    runInE2e(["test:e2e", ...projects.map((name) => `--project=${name}`), ...options, ...args]);
  };
}

const testTasks: Record<string, TestTask> = {
  e2e: playwrightTest({ projects: ["api", "web-journeys"], build: ["api", "kipivo"] }),
  "e2e:ui": playwrightTest({ projects: ["web-ui"] }),
  "e2e:all": (args) => {
    const bash = Bun.which("bash");
    if (!bash) throw new Error("Install Bash to run the full end-to-end suite.");
    execute(bash, ["tests/e2e/run-all.sh", ...args]);
  },
  "e2e:install": (args) => runInE2e(["playwright", "install", "chromium", ...args]),
  auth: playwrightTest({
    projects: ["auth-api", "auth", "auth-ui"],
    build: ["web", "api"],
    options: ["--workers=3"],
  }),
  resources: playwrightTest({ projects: ["resources"], build: ["api"] }),
  stories: storybookTest("test:stories"),
  ui: storybookTest("test:ui"),
  "ui:install": storybookTest("test:ui:install"),
};

function stripBunSeparator(args: string[]) {
  // Keep the leading separator handling of the former Bun scripts.
  return args[0] === "--" ? args.slice(1) : args;
}

const testRoot = {
  meta: { name: "kpdev test", description: "Run the test task" },
  async run(args: string[]) {
    await runCommand(turbo, { rawArgs: ["run", "test", ...stripBunSeparator(args)] });
  },
};

export default defineCommand({
  meta: testRoot.meta,
  async run({ rawArgs }) {
    const { words, options } = splitTaskArgs(rawArgs);
    const command = createTaskCommands(
      Object.keys(testTasks).sort(),
      options,
      (name, args) => testTasks[name](stripBunSeparator(args)),
      testRoot,
    );
    await runCommand(command, { rawArgs: words });
  },
});
