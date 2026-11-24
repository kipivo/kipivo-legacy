import { renderUsage, type CommandContext } from "citty";

type TaskRunner = (args: string[]) => void | Promise<void>;

type TaskCommand = {
  meta: { name: string; description: string };
  subCommands: Record<string, TaskCommand>;
  run: (context: CommandContext) => void | Promise<void>;
};

export function splitTaskArgs(args: string[]) {
  const firstOption = args.findIndex((arg) => arg.startsWith("-"));
  if (firstOption === -1) return { words: args, options: [] };
  return { words: args.slice(0, firstOption), options: args.slice(firstOption) };
}

export function createTaskCommands(
  taskNames: string[],
  options: string[],
  runTask: (task: string, args: string[]) => void | Promise<void>,
  rootTask?: { meta: TaskCommand["meta"]; run: TaskRunner },
) {
  const taskArgs = options[0] === "--" ? options.slice(1) : options;
  const help = ["-h", "--help"].includes(options[0]);

  function action(run?: TaskRunner): TaskCommand["run"] {
    return async ({ cmd, rawArgs }) => {
      // Citty also calls ancestor actions when their subcommand finishes.
      if (rawArgs.length) {
        if (!Object.hasOwn(cmd.subCommands ?? {}, rawArgs[0])) {
          throw new Error(`Unknown command "${rawArgs[0]}". Run kpdev --help.`);
        }
        return;
      }
      if (help || (!run && !options.length)) {
        console.log(await renderUsage(cmd));
        return;
      }
      if (!run) throw new Error("Select a task. Run kpdev --help to list tasks.");
      await run(taskArgs);
    };
  }

  function createCommand(meta: TaskCommand["meta"], run?: TaskRunner): TaskCommand {
    return {
      meta,
      subCommands: Object.create(null),
      run: action(run),
    };
  }

  const program = rootTask
    ? createCommand(rootTask.meta, rootTask.run)
    : createCommand({ name: "kpdev", description: "Run Kipivo development tasks" });
  const [, ...rootPath] = program.meta.name.split(" ");
  for (const name of taskNames) {
    let command = program;
    for (const word of name.split(":")) {
      command.subCommands[word] ??= createCommand({
        name: `${command.meta.name} ${word}`,
        description: `${word} commands`,
      });
      command = command.subCommands[word];
    }
    const taskName = [...rootPath, name].join(":");
    command.meta.description = `Run the ${taskName} task`;
    command.run = action((args) => runTask(name, args));
  }

  return program;
}
