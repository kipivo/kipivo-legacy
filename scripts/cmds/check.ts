import { runChecks } from "../check/run";
import { defineStrictCommand } from "../internal/command";

export default defineStrictCommand({
  meta: { name: "kpdev check", description: "Run repository validation" },
  args: {
    changed: { type: "boolean", description: "Check workspaces affected by local changes" },
    base: { type: "string", description: "Git ref to use with --changed" },
  },
  run(args) {
    if (args.base !== undefined && !args.changed) throw new Error("--base requires --changed.");
    process.exitCode = runChecks({ changed: args.changed, base: args.base });
  },
});
