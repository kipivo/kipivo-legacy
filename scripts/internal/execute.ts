import { spawnSync } from "node:child_process";
import { constants } from "node:os";

export function execute(executable: string, args: string[]) {
  // Replace the launcher so Ctrl-C and the exit status reach the task directly.
  if (process.platform !== "win32")
    process.execve?.(executable, [executable, ...args], process.env);
  process.exitCode = runSync(executable, args);
}

export function runSync(executable: string, args: string[], options?: { cwd?: string }) {
  const { error, signal, status } = spawnSync(executable, args, {
    cwd: options?.cwd,
    stdio: "inherit",
  });
  if (error) throw error;
  return status ?? (signal ? 128 + constants.signals[signal] : 1);
}
