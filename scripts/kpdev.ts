#!/usr/bin/env bun
import { defineCommand, runCommand } from "citty";
import { scripts } from "../package.json";
import { execute } from "./internal/execute";
import { ROOT } from "./internal/root";
import { createTaskCommands, splitTaskArgs } from "./internal/task-commands";

const INTERNAL_SCRIPTS = new Set(["kpdev", "kipivo", "kpvo", "prepare"]);

function listRunnableScripts(scripts: Record<string, string>, builtIns: object) {
  return Object.keys(scripts)
    .filter((name) => {
      const [command] = name.split(":", 1);
      return (
        command !== "build" && !INTERNAL_SCRIPTS.has(name) && !Object.hasOwn(builtIns, command)
      );
    })
    .sort();
}

async function main(argv: string[]) {
  const commands = {
    check: () => import("./cmds/check").then((module) => module.default),
    ci: () => import("./cmds/ci").then((module) => module.default),
    clean: () => import("./cmds/clean").then((module) => module.default),
    commit: () => import("./cmds/commit").then((module) => module.default),
    e2e: () => import("./cmds/test").then((module) => module.e2e),
    i18n: () => import("./cmds/i18n").then((module) => module.default),
    prepare: () => import("./cmds/prepare").then((module) => module.default),
    run: () => import("./cmds/run").then((module) => module.default(runnableScripts)),
    runner: () => import("./cmds/runner").then((module) => module.default),
    smoke: () => import("./cmds/smoke").then((module) => module.default),
    test: () => import("./cmds/test").then((module) => module.default),
    turbo: () => import("./cmds/turbo").then((module) => module.default),
  };
  const runnableScripts = listRunnableScripts(scripts, commands);
  const { words, options } = splitTaskArgs(argv);
  const program = createTaskCommands(runnableScripts, options, (task, args) =>
    execute(process.execPath, ["run", task, ...args]),
  );
  const root = defineCommand({
    ...program,
    subCommands: Object.assign(Object.create(null), program.subCommands, commands),
  });

  const rawArgs = Object.hasOwn(commands, argv[0]) ? argv : words;
  await runCommand(root, { rawArgs });
}

try {
  process.chdir(ROOT);
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`kpdev: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
