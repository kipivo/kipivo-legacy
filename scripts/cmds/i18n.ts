import { existsSync } from "node:fs";
import { defineGroupCommand, defineStrictCommand } from "../internal/command";
import { execute, runSync } from "../internal/execute";

export function compileI18n({ ifInstalled = false } = {}) {
  if (
    ifInstalled &&
    (!existsSync("packages/i18n/project.inlang/settings.json") ||
      !Bun.which("./packages/i18n/node_modules/.bin/paraglide-js"))
  ) {
    return 0;
  }
  return runSync(process.execPath, ["run", "--cwd", "packages/i18n", "compile"]);
}

const compile = defineStrictCommand({
  meta: {
    name: "kpdev i18n compile",
    description: "Compile the message catalogs into packages/i18n/generated",
  },
  args: {
    "if-installed": {
      type: "boolean",
      description: "Skip compilation when the i18n project or compiler is absent",
    },
  },
  run(args) {
    process.exitCode = compileI18n({ ifInstalled: args["if-installed"] });
  },
});

const check = defineStrictCommand({
  meta: {
    name: "kpdev i18n check",
    description: "Report unused and missing message ids",
  },
  run() {
    execute(process.execPath, ["scripts/check/i18n-messages.ts"]);
  },
});

export default defineGroupCommand(
  { name: "kpdev i18n", description: "Compile and check the message catalogs" },
  { compile, check },
);
