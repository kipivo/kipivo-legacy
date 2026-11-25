import { join } from "node:path";
import { runSync } from "../internal/execute";
import { ROOT } from "../internal/root";
import { planChangedChecks } from "./changed";

const CHECKS = [
  ["test", "scripts/check/docs.test.ts"],
  ["run", "format:check"],
  ["run", "lint"],
  ["run", "db:check"],
  ["run", "typecheck"],
  ["run", "tsc", "-p", ".railway/tsconfig.json"],
  ["run", "knip"],
  ["scripts/check/i18n-messages.ts"],
  [
    "test",
    "scripts/kpdev.test.ts",
    "scripts/check/i18n-usage.test.ts",
    "scripts/check/changed.test.ts",
    "scripts/ci/plan.test.ts",
  ],
  ["test", "apps/docs/scripts/search.test.ts"],
  ["run", "kpdev", "test"],
];

export function runChecks({ changed = false, base }: { changed?: boolean; base?: string } = {}) {
  let checks = CHECKS;
  if (changed) {
    const plan = planChangedChecks(ROOT, base);
    if ("full" in plan) {
      console.log(`Running the full check suite. ${plan.full}`);
    } else {
      checks = [];
      const lint = plan.files.filter((file) => /\.[cm]?[jt]sx?$/.test(file));
      if (plan.files.length)
        checks.push([
          "run",
          "oxfmt",
          "--check",
          "--no-error-on-unmatched-pattern",
          "--",
          ...plan.files,
        ]);
      if (lint.length)
        checks.push([
          "run",
          "oxlint",
          "--deny-warnings",
          "--no-error-on-unmatched-pattern",
          "--",
          ...lint,
        ]);
      if (plan.database) checks.push(["run", "db:check"]);
      if (plan.workspaces.length) {
        checks.push([
          join(ROOT, "node_modules", ".bin", "turbo"),
          "run",
          "typecheck",
          "test",
          ...plan.workspaces.map((name) => `--filter=...${name}`),
        ]);
      }
      if (!checks.length) console.log("No changes to check.");
    }
  }
  for (const args of checks) {
    const status = runSync(process.execPath, args, { cwd: ROOT });
    if (status !== 0) return status;
  }
  return 0;
}
