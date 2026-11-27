import { spawnSync } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { runSync } from "../internal/execute";
import { ROOT } from "../internal/root";
import { viteTaskArgs, viteTaskExecutable } from "../internal/vite-task";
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

function runChangedWorkspaceChecks(filters: string[]) {
  const executable = viteTaskExecutable();
  for (const task of ["typecheck", "test"]) {
    const selection = spawnSync(
      executable,
      viteTaskArgs([task, ...filters, "--dry-run", "--json", "--no-cache", "--ignore-depends-on"]),
      { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"], encoding: "utf8" },
    );
    if (selection.error) throw selection.error;
    if (selection.status !== 0) {
      // The pinned runner exits 1 when packages matched but none define this check.
      const expected = `error: Task "workspace:${task}" not found`;
      if (
        selection.status === 1 &&
        stripVTControlCharacters(selection.stderr).trim() === expected
      ) {
        console.log(`No ${task} task is defined for the selected workspaces.`);
        continue;
      }
      process.stderr.write(selection.stderr);
      return selection.status ?? 1;
    }

    const status = runSync(executable, viteTaskArgs([task, ...filters]), { cwd: ROOT });
    if (status !== 0) return status;
  }
  return 0;
}

export function runChecks({ changed = false, base }: { changed?: boolean; base?: string } = {}) {
  let checks = CHECKS;
  let filters: string[] = [];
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
      filters = plan.workspaces.map((name) => `--filter=...${name}`);
      if (!checks.length && !filters.length) console.log("No changes to check.");
    }
  }
  for (const args of checks) {
    const status = runSync(process.execPath, args, { cwd: ROOT });
    if (status !== 0) return status;
  }
  return filters.length ? runChangedWorkspaceChecks(filters) : 0;
}
