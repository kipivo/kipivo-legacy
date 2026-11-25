import { existsSync } from "node:fs";
import { defineStrictCommand } from "../internal/command";
import { execute } from "../internal/execute";
import { compileI18n } from "./i18n";

export default defineStrictCommand({
  meta: {
    name: "kpdev prepare",
    description: "Compile installed catalogs and set up local Git hooks",
  },
  run() {
    const status = compileI18n({ ifInstalled: true });
    if (status !== 0) {
      process.exitCode = status;
      return;
    }

    if (process.env.CI || !existsSync(".git")) return;
    const husky = Bun.which("./node_modules/.bin/husky");
    if (husky) execute(process.execPath, [husky]);
  },
});
