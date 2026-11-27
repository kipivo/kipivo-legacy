import { join } from "node:path";
import { ROOT } from "./root";

const workspaceTasks = new Set(["build", "dev", "test", "typecheck"]);
const optionsWithValues = new Set(["-F", "--filter", "--concurrency-limit", "--log"]);
const selectors = new Set([
  "-F",
  "--filter",
  "-r",
  "--recursive",
  "-t",
  "--transitive",
  "-w",
  "--workspace-root",
]);

export function viteTaskExecutable() {
  const executable = Bun.which("vp", { PATH: join(ROOT, "node_modules", ".bin") });
  if (!executable) throw new Error("Install the workspace dependencies to run Vite+.");
  return executable;
}

export function viteTaskArgs(rawArgs: string[]) {
  const [command, workspace, ...flags] = rawArgs;
  const args =
    workspaceTasks.has(command) && workspace && !workspace.startsWith("-")
      ? [command, `--filter=${workspace}`, "--fail-if-no-match", ...flags]
      : rawArgs;
  // vp run interprets all arguments after the task name as arguments to the task.
  const separator = args.indexOf("--");
  const runnerArgs = separator === -1 ? args : args.slice(0, separator);
  const taskArgs = separator === -1 ? [] : args.slice(separator + 1);
  const options: string[] = [];
  let task: string | undefined;
  let selectsPackages = false;

  for (let index = 0; index < runnerArgs.length; index++) {
    const arg = runnerArgs[index];
    if (!arg.startsWith("-")) {
      if (task) throw new Error("Pass arguments to the task after --.");
      task = arg;
      continue;
    }

    const [name] = arg.split("=", 1);
    if (selectors.has(name)) selectsPackages = true;
    options.push(arg);
    if (optionsWithValues.has(arg)) {
      const value = runnerArgs[++index];
      if (!value || value.startsWith("-")) throw new Error(`Missing value for ${arg}.`);
      options.push(value);
    }
  }

  if (!task) {
    if (taskArgs.length) throw new Error("Select a task before passing arguments.");
    return ["run", ...options];
  }

  const packageEnd = task.lastIndexOf("#") + 1;
  const name = task.slice(packageEnd);
  if (workspaceTasks.has(name) || name.startsWith("ci:")) {
    task = `${task.slice(0, packageEnd)}workspace:${name}`;
    if (!packageEnd && !selectsPackages) options.unshift("--recursive");
  }

  return ["run", ...options, task, ...taskArgs];
}
