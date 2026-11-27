import { planWorkingTree } from "../ci/plan";
import { ROOT } from "../internal/root";
import { runSmoke } from "../internal/smoke-process";
import { viteTaskArgs, viteTaskExecutable } from "../internal/vite-task";

function cliChanged() {
  try {
    return planWorkingTree().cli;
  } catch {
    // A checkout without usable Git history must still run the smoke test.
    return true;
  }
}

process.chdir(ROOT);
process.exitCode = await runSmoke(async (run) => {
  const rawArgs = process.argv.slice(2);
  const separator = rawArgs.indexOf("--");
  const affected = rawArgs.indexOf("--affected");
  if (affected !== -1 && (separator === -1 || affected < separator)) {
    if (!cliChanged()) {
      console.log("No changes affect CLI smoke tests.");
      return;
    }
    rawArgs.splice(affected, 1);
  }
  await run([viteTaskExecutable(), ...viteTaskArgs(rawArgs)]);
});
